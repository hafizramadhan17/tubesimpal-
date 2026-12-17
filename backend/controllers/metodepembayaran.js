const prisma = require("../lib/prisma");

const getMetodePembayaran = async (req, res) => {
  try {
    const metodePembayaran = await prisma.metode_Pembayaran.findMany({
      where: {
        kode_metode: {
          in: ["QRIS","QRIS_PENDING","CASH"],
        },
      },
    });

    const ready = require("../config/midtrans").sandboxReady;
    res.json(metodePembayaran.map(m => m.kode_metode === "CASH" ? m : {
      ...m, kode_metode:"QRIS", tersedia:ready,
      nama_metode:ready ? "QRIS (Sandbox, uang simulasi)" : "QRIS (uji belum aktif)"
    }));
  } catch (error) {
    console.error("Error Get Metode Pembayaran:", error);
    res.status(500).json({
      message: "Gagal mengambil metode pembayaran",
      detail: error.message,
    });
  }
};

module.exports = { getMetodePembayaran };
