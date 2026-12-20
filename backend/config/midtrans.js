const midtransClient = require("midtrans-client");

const snap = new midtransClient.Snap({
  isProduction: false,
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

snap.sandboxReady = Boolean(
  process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim() &&
  /^(?:SB-)?Mid-server-\S+$/.test(process.env.MIDTRANS_SERVER_KEY || "") &&
  /^(?:SB-)?Mid-client-\S+$/.test(process.env.MIDTRANS_CLIENT_KEY || "")
);
module.exports = snap;
