import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import makeWASocket, { 
  DisconnectReason, 
  useMultiFileAuthState, 
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  WAMessageStubType
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import QRCode from "qrcode";
import pino from "pino";
import path from "path";
import fs from "fs";
import multer from "multer";

const logger = pino({ level: "silent" });
const upload = multer({ dest: "uploads/" });

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
    },
  });

  const PORT = 3000;
  let sock: any = null;
  let qrCode: string | null = null;
  let connectionStatus: "connecting" | "connected" | "disconnected" = "disconnected";

  // Ensure auth directory exists
  const authDir = path.resolve(process.cwd(), "auth_info");
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir);
  }

  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  async function connectToWhatsApp() {
    const { version, isLatest } = await fetchLatestBaileysVersion();
    console.log(`using WA v${version.join(".")}, isLatest: ${isLatest}`);

    sock = makeWASocket({
      version,
      printQRInTerminal: false,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
    });

    sock.ev.on("connection.update", async (update: any) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        qrCode = await QRCode.toDataURL(qr);
        io.emit("qr", qrCode);
      }

      if (connection === "close") {
        const shouldReconnect = (lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
        console.log("connection closed due to ", lastDisconnect?.error, ", reconnecting ", shouldReconnect);
        connectionStatus = "disconnected";
        io.emit("status", connectionStatus);
        qrCode = null;
        if (shouldReconnect) {
          connectToWhatsApp();
        }
      } else if (connection === "open") {
        console.log("opened connection");
        connectionStatus = "connected";
        qrCode = null;
        io.emit("status", connectionStatus);
      }
    });

    sock.ev.on("creds.update", saveCreds);
  }

  // Initial connection attempt
  connectToWhatsApp();

  app.use(express.json());

  // API Routes
  app.get("/api/status", (req, res) => {
    res.json({ status: connectionStatus, qr: qrCode });
  });

  app.post("/api/connect", async (req, res) => {
    if (connectionStatus !== "connected") {
      await connectToWhatsApp();
    }
    res.json({ success: true });
  });

  app.post("/api/logout", async (req, res) => {
    if (sock) {
      await sock.logout();
      // Clear auth dir
      fs.rmSync(authDir, { recursive: true, force: true });
      fs.mkdirSync(authDir);
      connectionStatus = "disconnected";
      io.emit("status", connectionStatus);
    }
    res.json({ success: true });
  });

  app.post("/api/send-bulk", upload.single("attachment"), async (req: any, res) => {
    const { contacts, message } = req.body;
    const parsedContacts = JSON.parse(contacts);
    const file = req.file;

    if (connectionStatus !== "connected") {
      return res.status(400).json({ error: "WhatsApp not connected" });
    }

    res.json({ success: true, message: "Campaign started" });

    for (const contact of parsedContacts) {
      try {
        const jid = `${contact.number.replace(/\D/g, "")}@s.whatsapp.net`;
        const personalizedMessage = message.replace(/{name}/g, contact.name || "Customer");

        io.emit("message-status", { id: contact.id, status: "sending" });

        // Add a small delay to avoid being flagged as spam
        await new Promise(resolve => setTimeout(resolve, 3000 + Math.random() * 2000));

        if (file) {
          const buffer = fs.readFileSync(file.path);
          const mimeType = file.mimetype;
          
          if (mimeType.startsWith("image/")) {
            await sock.sendMessage(jid, { image: buffer, caption: personalizedMessage });
          } else if (mimeType.startsWith("video/")) {
            await sock.sendMessage(jid, { video: buffer, caption: personalizedMessage });
          } else {
            await sock.sendMessage(jid, { document: buffer, fileName: file.originalname, mimetype: mimeType, caption: personalizedMessage });
          }
        } else {
          await sock.sendMessage(jid, { text: personalizedMessage });
        }

        io.emit("message-status", { id: contact.id, status: "sent" });
      } catch (error) {
        console.error("Error sending message to", contact.number, error);
        io.emit("message-status", { id: contact.id, status: "failed" });
      }
    }

    io.emit("campaign-finished", { success: true });

    // Cleanup uploaded file
    if (file) {
      fs.unlinkSync(file.path);
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.resolve(process.cwd(), "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
