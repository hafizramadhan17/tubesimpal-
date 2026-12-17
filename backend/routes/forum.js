const router = require("express").Router();
const db = require("../lib/prisma");
const { identify, session } = require("../lib/session");

router.get("/", async (req,res) => {
  const uid = (await identify(req))?.id || 0;
  const posts = await db.$queryRaw`
    SELECT p.id, u.username AS "user", p.created AS time, p.content, p.image,
      (SELECT count(*)::int FROM reuse_private.likes WHERE post=p.id) AS likes,
      EXISTS(SELECT 1 FROM reuse_private.likes WHERE post=p.id AND uid=${uid}) AS "isLiked",
      (SELECT json_agg(r) FROM (
        SELECT a.username, c.content FROM reuse_private.replies c JOIN public."User" a ON a.id=c.uid
        WHERE c.post=p.id ORDER BY c.id DESC LIMIT 20
      ) r) AS replies
    FROM reuse_private.posts p JOIN public."User" u ON p.uid=u.id ORDER BY p.id DESC LIMIT 25`;
  res.json(posts);
});

router.use(session);
router.post("/", async (req,res) => {
  const {content,image=null} = req.body || {};
  if (typeof content !== "string" || !content.trim() || content.length>2000 ||
      (image !== null && (typeof image !== "string" || image.length>82000 ||
       !/^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/]+=*$/.test(image))))
    return res.status(400).json({message:"Maksimal 2000 karakter dan foto JPG/PNG 60 KB."});
  await db.$executeRaw`INSERT INTO reuse_private.posts(uid,content,image) VALUES (${req.user.id},${content.trim()},${image})`;
  res.sendStatus(201);
});
router.post("/:id", async (req,res) => {
  const id = Number(req.params.id);
  const {liked,content} = req.body || {};
  if (!Number.isSafeInteger(id) || id<1) return res.sendStatus(400);
  const uid = req.user.id;
  if (liked === true)
    await db.$executeRaw`INSERT INTO reuse_private.likes(post,uid) VALUES (${id},${uid}) ON CONFLICT DO NOTHING`;
  else if (liked === false)
    await db.$executeRaw`DELETE FROM reuse_private.likes WHERE post=${id} AND uid=${uid}`;
  else if (typeof content === "string" && content.trim() && content.length<=500)
    await db.$executeRaw`INSERT INTO reuse_private.replies(post,uid,content) VALUES (${id},${uid},${content.trim()})`;
  else return res.sendStatus(400);
  res.sendStatus(204);
});
module.exports = router;
