const crypto = require("node:crypto");
const db = require("./prisma");
const digest = token => crypto.createHash("sha256").update(token).digest("hex");

async function issue(uid) {
  const token = crypto.randomBytes(32).toString("hex");
  await db.$executeRaw`DELETE FROM reuse_private.sessions WHERE expires <= now()`;
  await db.$executeRaw`INSERT INTO reuse_private.sessions(digest,uid) VALUES (${digest(token)},${uid})`;
  return token;
}

async function identify(req) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get("Authorization") || "")?.[1];
  if (!token) return null;
  const [user] = await db.$queryRaw`
    SELECT u.id,u.role::text FROM reuse_private.sessions s JOIN public."User" u ON s.uid=u.id
    WHERE s.digest=${digest(token)} AND s.expires>now()`;
  return user;
}

async function session(req,res,next) {
  req.user = await identify(req);
  if (!req.user) return res.status(401).json({message:"Silakan masuk kembali."});
  next();
}

const owner = getId => (req,res,next) => {
  if (String(getId(req)) !== String(req.user.id))
    return res.status(403).json({message:"Akses ditolak."});
  next();
};
module.exports = { issue, identify, session, owner };
