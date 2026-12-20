const db = require("../lib/prisma");
const router = require("express").Router();
const {session} = require("../lib/session");
const upload = require("multer")({limits:{fileSize:1024*1024,files:1,fields:2,fieldSize:2048}});
const include = {
  metode_pembayaran:true, tracking_logs:true,
  user:{select:{username:true}},
  detail_transaksi:{include:{produk:{select:{id_user_seller:true,seller:{select:{username:true}}}}}}
};
const done = ["TERIMA","LUNAS","BATAL"];
const fail = (status,message) => {throw Object.assign(new Error(message),{status,publicMessage:message})};

async function attachCod(orders) {
  const cash = orders.filter(t => t.metode_pembayaran?.kode_metode === "CASH");
  if (!cash.length) return;
  const { Prisma } = require("@prisma/client");
  const events = await db.$queryRaw`
    SELECT trx,id,seller,actor,action,note,created,photo IS NOT NULL AS proof
    FROM reuse_private.cod_events
    WHERE trx IN (${Prisma.join(cash.map(t => t.id_transaksi))}) ORDER BY id`;
  const byOrder = new Map();
  for (const {trx,...event} of events) {
    if (!byOrder.has(trx)) byOrder.set(trx, []);
    byOrder.get(trx).push(event);
  }
  for (const t of cash) {
    t.cod = await groups(db, t, byOrder.get(t.id_transaksi) ?? []);
  }
}

async function groups(client,t,preloaded) {
  const events = preloaded ?? await client.$queryRaw`
    SELECT id,seller,actor,action,note,created,photo IS NOT NULL AS proof
    FROM reuse_private.cod_events WHERE trx=${t.id_transaksi} ORDER BY id`;
  const items=t.detail_transaksi;
  const ids=[...new Set(items.map(d=>d.produk.id_user_seller))].sort((a,b)=>a-b);
  const shipping=t.total_harga-items.reduce((v,d)=>v+d.subtotal,0);
  return ids.map((seller,i)=>{
    const rows=items.filter(d=>d.produk.id_user_seller===seller);
    const logs=events.filter(e=>e.seller===seller);
    const has=prefix=>t.tracking_logs.some(l=>l.status===prefix+"_SELLER_"+seller);
    const last=logs.at(-1)?.action;
    const state=(last==="BUKTI" && logs.some(e=>e.action==="KOMPLAIN") ? "KOMPLAIN" : last) || (has("SELESAI") || t.status_transaksi==="SELESAI" ? "LAMA" :
      t.status_transaksi==="BATAL" ? "BATAL" : has("DIKIRIM") ? "DIKIRIM" : "DIKEMAS");
    const fee=Math.floor(shipping/ids.length)+(i<shipping%ids.length?1:0);
    return {trx:t.id_transaksi,seller,buyer:t.user.username,shop:rows[0].produk.seller.username,
      amount:rows.reduce((v,d)=>v+d.subtotal,fee),fee,state,logs};
  });
}

router.use(session);
router.get("/admin",async(req,res)=>{
  if(req.user.role!=="ADMIN") return res.sendStatus(403);
  const orders=await db.transaksi.findMany({where:{metode_pembayaran:{kode_metode:"CASH"}},
    include,orderBy:{tanggal_transaksi:"desc"}});
  await attachCod(orders);
  const rows = orders.flatMap(t => t.cod);
  res.set("Cache-Control","no-store").json(rows.sort((a,b)=>Number(b.state==="KOMPLAIN")-Number(a.state==="KOMPLAIN")));
});
async function order(client,req){
  const t=await client.transaksi.findUnique({where:{id_transaksi:req.params.trx},include});
  const seller=Number(req.params.seller);
  if(!t || t.metode_pembayaran.kode_metode!=="CASH" ||
    !t.detail_transaksi.some(d=>d.produk.id_user_seller===seller)) fail(404,"Pesanan COD tidak ditemukan.");
  if(req.user.role!=="ADMIN" && ![seller,t.id_user].includes(req.user.id)) fail(403,"Akses ditolak.");
  return t;
}
router.get("/:trx/:seller",async(req,res)=>{
  const t=await order(db,req);
  res.set("Cache-Control","no-store").json((await groups(db,t)).find(g=>g.seller===Number(req.params.seller)));
});
router.get("/:trx/:seller/:id",async(req,res)=>{
  const t=await order(db,req);
  const [event]=await db.$queryRaw`SELECT photo,mime FROM reuse_private.cod_events
    WHERE trx=${t.id_transaksi} AND seller=${Number(req.params.seller)} AND id=${Number(req.params.id)}`;
  if(!event?.photo) return res.sendStatus(404);
  res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}).type(event.mime).send(Buffer.from(event.photo));
});
router.post("/:trx/:seller",(req,res,next)=>upload.single("photo")(req,res,err=>
  err ? res.status(400).json({message:"Gunakan satu foto maksimal 1 MB."}) : next()),async(req,res)=>{
  const {action,note=""}=req.body||{};
  const seller=Number(req.params.seller),uid=req.user.id,photo=req.file?.buffer||null;
  const mime=photo?.subarray(0,3).toString("hex")==="ffd8ff"?"image/jpeg":
    photo?.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"image/png":null;
  if((photo&&!mime)||(action==="BUKTI"&&!photo)) fail(400,"Lampirkan foto JPG atau PNG.");
  if(typeof note!=="string"||note.length>500||(["KOMPLAIN","BATAL","LUNAS"].includes(action)&&!note.trim()))
    fail(400,"Isi alasan hingga 500 karakter.");
  await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id_transaksi FROM public."Transaksi" WHERE id_transaksi=${req.params.trx} FOR UPDATE`;
    const t=await order(tx,req);
    const list=await groups(tx,t),g=list.find(row=>row.seller===seller);
    const buyer=t.id_user===uid && uid!==seller;
    const allowed =
      (action==="BUKTI" && uid===seller && !buyer && seller!==t.id_user && (g.state==="DIKIRIM" || (g.state==="KOMPLAIN" && !g.logs.some(e=>e.action==="BUKTI")))) ||
      (buyer && action==="TERIMA" && g.state==="BUKTI") ||
      (buyer && action==="KOMPLAIN" && ["DIKIRIM","BUKTI"].includes(g.state)) ||
      (req.user.role==="ADMIN" && ![t.id_user,seller].includes(uid) && g.state==="KOMPLAIN" && (action==="BATAL" || (action==="LUNAS" && g.logs.some(e=>e.action==="BUKTI"))));
    if(!allowed) fail(409,"Aksi tidak sesuai akun atau status terbaru. Muat ulang pesanan.");
    await tx.$executeRaw`INSERT INTO reuse_private.cod_events(trx,seller,actor,action,note,photo,mime)
      VALUES(${g.trx},${seller},${uid},${action},${note.trim()},${photo},${mime})`;
    if (!(action==="BUKTI" && g.state==="KOMPLAIN")) g.state=action;
    const complete=list.every(r=>done.includes(r.state)||r.state==="LAMA");
    const cancelled=list.filter(r=>r.state==="BATAL").length;
    const disputed=list.some(r=>r.state==="KOMPLAIN");
    const status=disputed?"DALAM_SENGKETA":!complete?"DIPROSES":cancelled===list.length?"BATAL":cancelled?"SELESAI_SEBAGIAN":"SELESAI";
    const pay=cancelled===list.length?"DIBATALKAN":cancelled||list.some(r=>r.state==="LAMA")?"PERLU_REKONSILIASI":"LUNAS";
    const logs=[{status:"COD_"+action+"_SELLER_"+seller}];
    if(["TERIMA","LUNAS"].includes(action)) logs.push({status:"SELESAI_SELLER_"+seller});
    await tx.transaksi.update({where:{id_transaksi:g.trx},data:{status_transaksi:status,
      ...(complete?{pembayaran:{update:{status_pembayaran:pay,...(pay==="LUNAS"?{tanggal_pembayaran:new Date()}:{})}}}:{}),
      tracking_logs:{create:logs}}});
  },{timeout:20000,maxWait:10000});
  res.json({message:"Status COD diperbarui."});
});
router.use((err,req,res,next)=>res.status(err.publicMessage?err.status:500).json({message:err.publicMessage||"Gagal memproses COD."}));
module.exports=router;

module.exports.attachCod = attachCod;
