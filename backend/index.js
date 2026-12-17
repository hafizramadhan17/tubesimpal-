const express = require("express");
const cors = require("cors");

require("dotenv").config();

// Import routes
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const addressRoutes = require("./routes/addressRoutes");
const adminRoutes = require("./routes/adminRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const productRoutes = require("./routes/productRoutes");
const keranjangRoutes = require("./routes/keranjangRoutes");
const jasaKirimRoutes = require("./routes/jasakirimRoutes");
const metodePembayaranRoutes = require("./routes/metodepembayaranRoutes");
const transaksiRoutes = require("./routes/transaksiRoutes");

const app = express();

// Allowed frontend origins
const allowedOrigins = [
  "http://localhost:3000",
  "https://reusemarket.vercel.app",
];

app.use(
  cors({
    origin: function (origin, callback) {
      // Izinkan request tanpa origin seperti Postman / server-to-server
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    credentials: true,
  })
);

app.use(express.json());
app.set("json replacer", (key,value) =>
  ["password","detail"].includes(key) ? undefined : value);
const { session, owner } = require("./lib/session");
const ownPath = owner(req => req.params.uid);
app.use("/api/forum", require("./routes/forum"));
app.use("/api/users/upgrade/:uid", session, ownPath, (req,res,next) =>
  req.user.role === "BUYER" ? next() : res.sendStatus(403));
app.use("/api/users/:uid", (req,res,next) =>
  req.params.uid === "upgrade" && req.user ? next() : session(req,res,() => ownPath(req,res,next)));
app.use(["/api/alamat/:uid","/api/keranjang/:uid"], session, ownPath);
app.use("/admin", session, (req,res,next) =>
  req.user.role === "ADMIN" ? next() : res.status(403).json({message:"Akses ditolak."}));
app.use("/api/products", (req,res,next) => {
  if (["GET","HEAD"].includes(req.method)) return next();
  session(req,res,() => req.user.role === "SELLER" ? next() : res.sendStatus(403));
});
app.use(["/api/transaksi/user/:uid","/api/transaksi/seller/:uid"], session, ownPath);
app.post("/api/transaksi", session, owner(req => req.body?.id_user));
app.put("/api/transaksi/:id/konfirmasi-kirim", session, owner(req => req.body?.id_seller));


// Root endpoint
app.get("/", (req, res) => {
  res.send("Backend ReUseMarket running");
});

// API routes
app.use("/", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/alamat", addressRoutes);
app.use("/admin", adminRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/keranjang", keranjangRoutes);
app.use("/api/jasa-kirim", jasaKirimRoutes);
app.use("/api/metode-pembayaran", metodePembayaranRoutes);
app.use("/api/transaksi", transaksiRoutes);

app.use((err,req,res,next) => {
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({message:"Permintaan gagal diproses."});
});

// Listener untuk local / Render
const PORT = process.env.PORT || 5050;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;