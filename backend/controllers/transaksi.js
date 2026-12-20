const prisma = require("../lib/prisma");
const snap = require("../config/midtrans");

const getTransaksiInclude = (sellerId = null) => ({
  user: { select: { username: true } },
  detail_transaksi: {
    where: sellerId
      ? {
          produk: {
            is: {
              id_user_seller: sellerId,
            },
          },
        }
      : undefined,
    include: {
      produk: {
        include: {
          seller: {
            select: {
              username: true,
              email: true,
            },
          },
          kategori: true,
        },
      },
    },
  },
  alamat: true,
  jasa_kirim: true,
  metode_pembayaran: true,
  pembayaran: true,
  tracking_logs: {
    orderBy: {
      waktu: "asc",
    },
  },
});

const updateSellerSelesaiJikaLewatSatuMenit = async (trx) => {
  if (trx.metode_pembayaran?.kode_metode === "CASH") return trx;
  const sellerIds = [
    ...new Set(
      trx.detail_transaksi
        ?.map((detail) => detail.produk?.id_user_seller)
        .filter(Boolean),
    ),
  ];

  let updatedTrx = trx;

  for (const sellerId of sellerIds) {
    const logDikirim = updatedTrx.tracking_logs?.find(
      (log) => log.status === `DIKIRIM_SELLER_${sellerId}`,
    );

    const sudahSelesai = updatedTrx.tracking_logs?.some(
      (log) => log.status === `SELESAI_SELLER_${sellerId}`,
    );

    if (!logDikirim || sudahSelesai) continue;

    const waktuDikirim = new Date(logDikirim.waktu).getTime();
    const selisihMenit = (Date.now() - waktuDikirim) / (1000 * 60);

    if (selisihMenit >= 1) {
      updatedTrx = await prisma.transaksi.update({
        where: {
          id_transaksi: updatedTrx.id_transaksi,
        },
        data: {
          tracking_logs: {
            create: {
              status: `SELESAI_SELLER_${sellerId}`,
            },
          },
        },
        include: getTransaksiInclude(),
      });
    }
  }

  const semuaSellerSelesai =
    sellerIds.length > 0 &&
    sellerIds.every((sellerId) =>
      updatedTrx.tracking_logs?.some(
        (log) => log.status === `SELESAI_SELLER_${sellerId}`,
      ),
    );

  if (semuaSellerSelesai && updatedTrx.status_transaksi !== "SELESAI") {
    updatedTrx = await prisma.transaksi.update({
      where: {
        id_transaksi: updatedTrx.id_transaksi,
      },
      data: {
        status_transaksi: "SELESAI",
      },
      include: getTransaksiInclude(),
    });
  }

  return updatedTrx;
};

const createTransaksi = async (req, res) => {
  try {
    const {
      id_user,
      id_produk,
      id_alamat,
      id_jasa_kirim,
      id_metode_pembayaran,
      kuantitas,
      items,
    } = req.body;

    const userId = Number(id_user);

    if (!id_user || !id_alamat || !id_jasa_kirim || !id_metode_pembayaran) {
      return res.status(400).json({
        message: "Data transaksi belum lengkap",
      });
    }

    if (Number.isNaN(userId)) {
      return res.status(400).json({
        message: "ID user tidak valid",
      });
    }

    const normalizedItems =
      Array.isArray(items) && items.length > 0
        ? items.map((item) => ({
            id_produk: item.id_produk,
            kuantitas: Number(item.kuantitas ?? 1),
          }))
        : [
            {
              id_produk,
              kuantitas: Number(kuantitas ?? 1),
            },
          ];

    for (const item of normalizedItems) {
      if (!item.id_produk || !Number.isSafeInteger(item.kuantitas) || item.kuantitas <= 0) {
        return res.status(400).json({
          message: "Data produk tidak valid",
        });
      }
    }

    const alamat = await prisma.alamat.findFirst({
      where: {
        id_alamat,
        id_user: userId,
      },
    });

    if (!alamat) {
      return res.status(404).json({
        message: "Alamat tidak ditemukan atau bukan milik user ini",
      });
    }

    const jasaKirim = await prisma.jasa_Kirim.findUnique({
      where: {
        id_jasa: id_jasa_kirim,
      },
    });

    if (!jasaKirim) {
      return res.status(404).json({
        message: "Jasa kirim tidak ditemukan",
      });
    }

    const metode = await prisma.metode_Pembayaran.findUnique({
      where: {
        id_metode: id_metode_pembayaran,
      },
    });

    if (!metode || (metode.kode_metode !== "CASH" &&
        (!snap.sandboxReady || !["QRIS","QRIS_PENDING"].includes(metode.kode_metode)))) {
      return res.status(404).json({
        message: "Metode pembayaran tidak ditemukan",
      });
    }

    const produkIds = normalizedItems.map((item) => item.id_produk);

    const produkList = await prisma.produk.findMany({
      where: {
        id_produk: {
          in: produkIds,
        },
      },
    });

    if (produkList.length !== produkIds.length) {
      return res.status(404).json({
        message: "Ada produk yang tidak ditemukan",
      });
    }

    for (const item of normalizedItems) {
      const produk = produkList.find((p) => p.id_produk === item.id_produk);

      if (!produk) {
        return res.status(404).json({
          message: "Produk tidak ditemukan",
        });
      }

      if (produk.stok < item.kuantitas) {
        return res.status(400).json({
          message: `Stok ${produk.nama_produk} tidak cukup. Stok tersedia hanya ${produk.stok}`,
        });
      }
    }

    if (metode.kode_metode === "CASH" && produkList.some(p => p.id_user_seller === userId))
      return res.status(400).json({message:"Tidak bisa membeli produk sendiri dengan COD."});

    const totalProduk = normalizedItems.reduce((total, item) => {
      const produk = produkList.find((p) => p.id_produk === item.id_produk);
      return total + produk.harga * item.kuantitas;
    }, 0);

    const totalHarga = totalProduk + jasaKirim.harga_pengiriman;

    const statusTransaksi =
      metode.kode_metode === "CASH" ? "DIKEMAS" : "BELUM_BAYAR";

    const statusPembayaran =
      metode.kode_metode === "CASH" ? "BAYAR_DI_TEMPAT" : "MENUNGGU_PEMBAYARAN";

    let midtransToken = null;
    const transaksi = await prisma.$transaction(async (tx) => {
      const transaksiBaru = await tx.transaksi.create({
        data: {
          id_user: userId,
          id_alamat,
          id_jasa_kirim,
          id_metode_pembayaran,
          total_harga: totalHarga,
          status_transaksi: statusTransaksi,

          detail_transaksi: {
            create: normalizedItems.map((item) => {
              const produk = produkList.find(
                (p) => p.id_produk === item.id_produk,
              );

              return {
                id_produk: item.id_produk,
                kuantitas: item.kuantitas,
                harga_satuan: produk.harga,
                subtotal: produk.harga * item.kuantitas,
              };
            }),
          },

          pembayaran: {
            create: {
              status_pembayaran: statusPembayaran,
            },
          },

          tracking_logs: {
            create:
              metode.kode_metode === "CASH"
                ? [
                    { status: "Transaksi dibuat" },
                    { status: "Pesanan sedang dikemas" },
                  ]
                : [
                    { status: "Transaksi dibuat" },
                    { status: "Menunggu pembayaran" },
                  ],
          },
        },
        include: {
          user: true,
          detail_transaksi: {
            include: {
              produk: {
                include: {
                  seller: {
                    select: {
                      username: true,
                      email: true,
                    },
                  },
                  kategori: true,
                },
              },
            },
          },
          alamat: true,
          jasa_kirim: true,
          metode_pembayaran: true,
          pembayaran: true,
          tracking_logs: {
            orderBy: {
              waktu: "asc",
            },
          },
        },
      });

      if (metode.kode_metode === "CASH") {
        for (const item of normalizedItems) {
          await tx.produk.update({
            where: {
              id_produk: item.id_produk, stok:{gte:item.kuantitas}, status_produk:"AKTIF",
            },
            data: {
              stok: {
                decrement: item.kuantitas,
              },
            },
          });
        }
      }

      await tx.keranjang.deleteMany({
        where: {
          id_user: userId,
          id_produk: {
            in: produkIds,
          },
        },
      });

      if (metode.kode_metode !== "CASH") {
        const parameter = {
          enabled_payments: ["gopay"],
          transaction_details: {
            order_id: transaksiBaru.id_transaksi,
            gross_amount: totalHarga,
          },
          expiry: {
            unit: "minute",
            duration: 5,
          },
          customer_details: {
            first_name: transaksiBaru.user.username,
            email: transaksiBaru.user.email,
          },
          item_details: [
            ...transaksiBaru.detail_transaksi.map((detail) => ({
              id: detail.produk.id_produk,
              price: detail.harga_satuan,
              quantity: detail.kuantitas,
              name: detail.produk.nama_produk,
            })),
            {
              id: jasaKirim.id_jasa,
              price: jasaKirim.harga_pengiriman,
              quantity: 1,
              name: jasaKirim.nama_jasa,
            },
          ],
        };
  
        midtransToken = await snap.createTransactionToken(parameter);
      }
  
      return transaksiBaru;
    }, {timeout:20000});

    res.status(201).json({
      message: "Transaksi berhasil dibuat",
      transaksi,
      midtransToken,
    });
  } catch (error) {
    console.error("Error Create Transaksi:", error);
    res.status(500).json({
      message: "Gagal membuat transaksi",
      detail: error.message,
    });
  }
};

const getTransaksiByUser = async (req, res) => {
  try {
    const id_user = parseInt(req.params.id_user);

    if (Number.isNaN(id_user)) {
      return res.status(400).json({
        message: "ID user tidak valid",
      });
    }

    const transaksi = await prisma.transaksi.findMany({
      where: {
        id_user,
      },
      include: getTransaksiInclude(),
      orderBy: {
        tanggal_transaksi: "desc",
      },
    });

    const rows = [];
    for (const trx of transaksi) {
      rows.push(await updateSellerSelesaiJikaLewatSatuMenit(trx));
    }
    await require("./cod").attachCod(rows);
    res.set("Cache-Control", "no-store").json(rows);
  } catch (error) {
    console.error("Error Get Transaksi:", error);
    res.status(500).json({
      message: "Gagal mengambil transaksi",
      detail: error.message,
    });
  }
};

const getTransaksiBySeller = async (req, res) => {
  try {
    const id_seller = parseInt(req.params.id_seller);

    if (Number.isNaN(id_seller)) {
      return res.status(400).json({
        message: "ID seller tidak valid",
      });
    }

    const transaksi = await prisma.transaksi.findMany({
      where: {
        detail_transaksi: {
          some: {
            produk: {
              is: {
                id_user_seller: id_seller,
              },
            },
          },
        },
      },
      include: getTransaksiInclude(),
      orderBy: {
        tanggal_transaksi: "desc",
      },
    });

    const rows = [];
    for (const trx of transaksi) {
      rows.push(await updateSellerSelesaiJikaLewatSatuMenit(trx));
    }
    await require("./cod").attachCod(rows);
    // Split shipping before limiting the response to this seller.
    for (const t of rows) {
      t.detail_transaksi = t.detail_transaksi.filter(d => d.produk.id_user_seller === id_seller);
      if (t.cod) t.cod = t.cod.filter(g => g.seller === id_seller);
      t.tracking_logs = t.tracking_logs.filter(l =>
        !l.status.includes("_SELLER_") || l.status.endsWith("_SELLER_" + id_seller)
      );
    }
    res.set("Cache-Control", "no-store").json(rows);
  } catch (error) {
    console.error("Error Get Transaksi Seller:", error);
    res.status(500).json({
      message: "Gagal mengambil pesanan masuk seller",
      detail: error.message,
    });
  }
};

const konfirmasiKirim = async (req, res) => {
  try {
    const { id_transaksi } = req.params;
    const id_seller = Number(req.body.id_seller);

    if (!id_transaksi) {
      return res.status(400).json({
        message: "ID transaksi wajib dikirim",
      });
    }

    if (!id_seller || Number.isNaN(id_seller)) {
      return res.status(400).json({
        message: "ID seller tidak valid",
      });
    }

    const transaksi = await prisma.transaksi.findFirst({
      where: {
        id_transaksi,
        detail_transaksi: {
          some: {
            produk: {
              is: {
                id_user_seller: id_seller,
              },
            },
          },
        },
      },
      include: getTransaksiInclude(),
    });

    if (!transaksi) {
      return res.status(404).json({
        message: "Transaksi tidak ditemukan atau bukan pesanan seller ini",
      });
    }

    if (["BELUM_BAYAR","BATAL","SELESAI","SELESAI_SEBAGIAN"].includes(transaksi.status_transaksi)) {
      return res.status(400).json({
        message: "Pesanan belum dibayar, belum bisa dikirim",
      });
    }

    const statusLog = `DIKIRIM_SELLER_${id_seller}`;

    const sudahAdaLogDikirim = transaksi.tracking_logs?.some(
      (log) => log.status === statusLog,
    );

    if (sudahAdaLogDikirim) {
      return res.status(400).json({
        message: "Pesanan seller ini sudah dikonfirmasi dikirim",
      });
    }

    const updated = await prisma.transaksi.update({
      where: {
        id_transaksi,
      },
      data: {
        tracking_logs: {
          create: {
            status: statusLog,
          },
        },
      },
      include: getTransaksiInclude(id_seller),
    });

    res.json({
      message: "Pesanan berhasil dikonfirmasi dikirim",
      transaksi: updated,
    });
  } catch (error) {
    console.error("Error Konfirmasi Kirim:", error);
    res.status(500).json({
      message: "Gagal konfirmasi kirim",
      detail: error.message,
    });
  }
};

const handleNotification = async (req, res) => {
  try {
    const crypto = require("crypto");
    if (!snap.sandboxReady) return res.sendStatus(503);
    const notification = req.body;
    const {
      order_id,
      transaction_status,
      status_code,
      gross_amount,
      signature_key,
    } = notification;

    if (!order_id || !transaction_status) {
      return res.status(400).json({ message: "Payload tidak valid" });
    }

    // 1. Verifikasi Signature Key Midtrans untuk Keamanan
    const signatureSecret = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    if (!signatureSecret) return res.sendStatus(503);
    const hashed = crypto
      .createHash("sha512")
      .update(`${order_id}${status_code}${gross_amount}${signatureSecret}`)
      .digest("hex");

    if (hashed !== signature_key) {
      return res.status(403).json({ message: "Signature tidak valid" });
    }

    // 2. Cari Transaksi berdasarkan id_transaksi
    const transaksi = await prisma.transaksi.findUnique({
      where: { id_transaksi: order_id },
      include: {
        detail_transaksi: true,
        pembayaran: true,
      },
    });

    if (!transaksi) {
      return res.status(404).json({ message: "Transaksi tidak ditemukan" });
    }

    const verified = await snap.transaction.status(order_id);
    if (verified.order_id !== order_id || verified.transaction_status !== transaction_status ||
        Number(verified.gross_amount) !== transaksi.total_harga ||
        Number(gross_amount) !== transaksi.total_harga ||
        (transaction_status === "capture" && verified.fraud_status !== "accept"))
      return res.sendStatus(403);
    const currentPaymentStatus = transaksi.pembayaran?.status_pembayaran;

    // Mencegah duplikasi pemrosesan log tracking, stok ganda, dan overwrite status final
    if (
      currentPaymentStatus === "LUNAS" ||
      currentPaymentStatus === "KEDALUWARSA" ||
      currentPaymentStatus === "DIBATALKAN"
    ) {
      return res.json({ message: "Notifikasi diabaikan karena status pembayaran sudah final" });
    }

    let statusTransaksiUpdate = null;
    let statusPembayaranUpdate = null;
    let trackingLogMessage = null;
    let shouldReduceStock = false;

    // 3. Petakan transaction_status Midtrans ke Database
    if (transaction_status === "settlement" || transaction_status === "capture") {
      statusTransaksiUpdate = "DIKEMAS";
      statusPembayaranUpdate = "LUNAS";
      trackingLogMessage = "Pembayaran berhasil diterima";
      // Hanya kurangi stok jika status pembayaran sebelumnya belum lunas (mencegah double decrement)
      if (transaksi.pembayaran?.status_pembayaran !== "LUNAS") {
        shouldReduceStock = true;
      }
    } else if (transaction_status === "expire") {
      statusTransaksiUpdate = "BATAL";
      statusPembayaranUpdate = "KEDALUWARSA";
      trackingLogMessage = "Pembayaran kedaluwarsa";
    } else if (transaction_status === "cancel" || transaction_status === "deny") {
      statusTransaksiUpdate = "BATAL";
      statusPembayaranUpdate = "DIBATALKAN";
      trackingLogMessage = "Pembayaran dibatalkan";
    } else if (transaction_status === "pending") {
      statusTransaksiUpdate = "BELUM_BAYAR";
      statusPembayaranUpdate = "MENUNGGU_PEMBAYARAN";
      if (currentPaymentStatus !== "MENUNGGU_PEMBAYARAN") {
        trackingLogMessage = "Menunggu pembayaran";
      }
    }

    if (statusTransaksiUpdate && statusPembayaranUpdate) {
      await prisma.$transaction(async (tx) => {
        const acquired = await tx.transaksi.updateMany({
          where:{id_transaksi:order_id,status_transaksi:"BELUM_BAYAR"},
          data:{status_transaksi:statusTransaksiUpdate}
        });
        if (!acquired.count) return;
        await tx.transaksi.update({
          where: { id_transaksi: order_id },
          data: {
            status_transaksi: statusTransaksiUpdate,
            pembayaran: {
              update: {
                status_pembayaran: statusPembayaranUpdate,
              },
            },
            tracking_logs: trackingLogMessage
              ? {
                  create: {
                    status: trackingLogMessage,
                  },
                }
              : undefined,
          },
        });

        // Kurangi stok jika pembayaran sukses/settlement
        if (shouldReduceStock) {
          for (const item of transaksi.detail_transaksi) {
            await tx.produk.update({
              where: { id_produk: item.id_produk, stok:{gte:item.kuantitas} },
              data: {
                stok: {
                  decrement: item.kuantitas,
                },
              },
            });
          }
        }
      });
    }

    res.json({ message: "Notifikasi berhasil diproses" });
  } catch (error) {
    console.error("Error Handle Midtrans Notification:", error);
    res.status(500).json({
      message: "Gagal memproses notifikasi",
      detail: error.message,
    });
  }
};

module.exports = {
  createTransaksi,
  getTransaksiByUser,
  getTransaksiBySeller,
  konfirmasiKirim,
  handleNotification,
};
