"use client";
import { useState, useEffect, useCallback } from "react";
import { apiFetch, REUSEMARKET_API_URL } from "@/lib/api";

type Mode = "buyer" | "seller" | "admin";
export type Row = {
  trx:string; seller:number; buyer:string; shop:string; fee:number; amount:number; state:string;
  logs:{id:number; action:string; note:string; created:string; proof:boolean; actor:number}[];
};
const labels:Record<string,string> = {
  DIKEMAS:"Sedang dikemas", DIKIRIM:"Dikirim · menunggu bukti penjual",
  BUKTI:"Bukti penjual diunggah", TERIMA:"Lunas · dikonfirmasi pembeli",
  KOMPLAIN:"Dalam sengketa", LUNAS:"Lunas · keputusan admin", BATAL:"Dibatalkan",
  LAMA:"Pesanan lama · sudah ditutup"
};
const buttons:Record<string,string> = {
  BUKTI:"Kirim bukti penerimaan uang", TERIMA:"Barang diterima & sudah dibayar",
  KOMPLAIN:"Ajukan komplain", LUNAS:"Putuskan lunas", BATAL:"Batalkan bagian toko ini"
};
const base=REUSEMARKET_API_URL+"/api/transaksi/cod/";
const money=(v:number)=>"Rp "+v.toLocaleString("id-ID");

function Card({row,mode,refresh}:{row:Row;mode:Mode;refresh:()=>void}){
  const [action,setAction]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [image,setImage]=useState("");
  useEffect(()=>()=>{if(image) URL.revokeObjectURL(image)},[image]);
  const url=base+row.trx+"/"+row.seller;
  const hasProof=row.logs.some(l=>l.action==="BUKTI");
  const actions=mode==="admin" ? (row.state==="KOMPLAIN"?(hasProof?["LUNAS","BATAL"]:["BATAL"]):[]) :
    mode==="seller" ? ((row.state==="DIKIRIM" || (row.state==="KOMPLAIN" && !hasProof))?["BUKTI"]:[]) :
    row.state==="BUKTI"?["TERIMA","KOMPLAIN"]:row.state==="DIKIRIM"?["KOMPLAIN"]:[];
  async function proof(id:number){
    try {
      const res=await apiFetch(url+"/"+id);
      if(!res.ok) throw Error();
      setImage(URL.createObjectURL(await res.blob()));
    } catch {setError("Foto tidak bisa dibuka.");}
  }
  async function send(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busy)return;
    const body=new FormData(e.currentTarget);
    const file=body.get("photo");
    if(file instanceof File && file.size>1048576) return setError("Foto maksimal 1 MB.");
    if(!window.confirm(buttons[action]+" untuk "+row.shop+" ("+money(row.amount)+")?"))return;
    body.set("action",action);
    setError(""); setBusy(true);
    try {
      const res=await apiFetch(url,{method:"POST",body});
      if(!res.ok) throw Error((await res.json()).message);
      setAction(""); refresh();
    }catch(err){setError(err instanceof Error?err.message:"Coba lagi.");}
    finally{setBusy(false);}
  }
  return <section className="rounded-2xl border border-white/10 bg-[#10271d] p-5 text-sm text-white space-y-3">
    {mode==="admin" && <p className="break-all">{row.buyer} → {row.shop} · {row.trx}</p>}
    <div className="flex flex-wrap justify-between gap-2">
      <strong>COD · {money(row.amount)}</strong>
      <span className={row.state==="KOMPLAIN"?"text-amber-300":"text-emerald-300"}>{labels[row.state]}</span>
    </div>
    <small className="text-gray-300">Termasuk ongkir {money(row.fee)} untuk toko ini.</small>
    {row.state==="BUKTI" && <p>Menunggu konfirmasi pembeli.</p>}
    {row.state==="KOMPLAIN" && !hasProof && <p>Menunggu bukti penjual. Admin hanya dapat menyatakan lunas setelah ada bukti.</p>}
    {row.logs.map(l=><div key={l.id} className="border-t border-white/10 pt-2 break-words">
      {labels[l.action]} · {new Date(l.created).toLocaleString("id-ID")}
      {mode==="admin" && " · Akun #"+l.actor}
      {l.note && <p>{l.note}</p>}
      {l.proof && <button type="button" className="ml-2 underline text-emerald-300" onClick={()=>proof(l.id)}>Lihat bukti</button>}
    </div>)}
    {image && <div><img alt="Bukti COD" className="max-h-80 max-w-full" src={image}/><button onClick={()=>setImage("")}>Tutup foto</button></div>}
    <div className="flex flex-wrap gap-2">{actions.map(a=><button key={a} disabled={busy} type="button"
      className={"rounded-xl px-4 py-2 font-bold "+(["BATAL","KOMPLAIN"].includes(a)?"bg-rose-800":"bg-green-700")}
      onClick={()=>{setAction(a);setError("")}}>{buttons[a]}</button>)}</div>
    {actions.includes(action) && <form onSubmit={send} className="space-y-3 bg-black/20 rounded-xl p-4">
      <strong>{buttons[action]}</strong>
      {action==="TERIMA"?<p>Konfirmasi hanya jika barang sudah diterima dan kamu sudah membayar. Pesanan toko ini akan ditutup.</p>:
        <textarea className="block w-full p-3 bg-white/10 rounded-xl" name="note" required={action!=="BUKTI"} maxLength={500} placeholder={action==="BUKTI"?"Catatan penjual (opsional)":"Jelaskan alasan (wajib)"}/>}
      {["BUKTI","KOMPLAIN"].includes(action) && <label className="block">
        Foto nota atau bukti kurir {action==="BUKTI"?"(wajib)":"(opsional)"} · JPG/PNG hingga 1 MB. Tutupi data pribadi.
        <input className="block mt-2 max-w-full" name="photo" type="file" required={action==="BUKTI"} accept="image/jpeg,image/png"/>
      </label>}
      {action==="BATAL" && <p>Stok dan uang tunai perlu diperiksa manual. Aplikasi tidak mengirim pengembalian uang.</p>}
      <button disabled={busy} className="bg-green-700 px-4 py-2 rounded-xl">{busy?"Menyimpan…":"Konfirmasi"}</button>
      <button type="button" disabled={busy} className="ml-4" onClick={()=>setAction("")}>Kembali</button>
    </form>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
  </section>;
}

export default function CodPanel({mode,path="admin",onSaved,initial}:{mode:Mode;initial?:Row;path?:string;onSaved?:()=>void}){
  const [rows,setRows]=useState<Row[]>([]);
  const [message,setMessage]=useState(initial ? "" : "Memuat COD…");
  const load=useCallback(async()=>{
    try{
      const res=await apiFetch(base+path);
      if(!res.ok) throw Error();
      const data=await res.json();
      setRows(Array.isArray(data)?data:[data]);
      setMessage(data.length===0?"Belum ada pesanan COD.":"");
    }catch{setMessage("Status COD gagal dimuat.");}
  },[path]);
  useEffect(()=>{if (!initial) void load()},[load,initial]);
  return <div className="p-4 space-y-3 text-white bg-[#0d1913] rounded-2xl">
    <div className="flex justify-between text-xs"><b>{mode==="admin"?"Pemantauan & sengketa COD":"Pembayaran saat diterima"}</b>
      <button onClick={()=>initial ? onSaved?.() : void load()} className="underline">Muat ulang</button></div>
    {message && <p>{message}</p>}
    <div className="space-y-3 max-h-[520px] overflow-y-auto">{(initial ? [initial] : rows).map(row=>
      <Card key={row.trx+":"+row.seller} row={row} mode={mode} refresh={()=>{if (onSaved) onSaved(); else void load()}}/>
    )}</div>
  </div>;
}
