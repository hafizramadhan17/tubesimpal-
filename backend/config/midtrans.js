const midtransClient = require("midtrans-client");

const snap = new midtransClient.Snap({
  isProduction: false,
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

snap.sandboxReady = Boolean(
  process.env.MIDTRANS_SERVER_KEY?.startsWith("SB-Mid-server-") &&
  process.env.MIDTRANS_CLIENT_KEY?.startsWith("SB-Mid-client-")
);
module.exports = snap;
