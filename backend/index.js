import "./loadEnv.js";

import express from "express";
import http from "node:http";
import { Server } from "socket.io";
import cors from "cors";
import mongoose from "mongoose";

import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/users.js";
import messageRoutes from "./routes/messages.js";
import groupRoutes from "./routes/groups.js";
import groupMessageRoutes from "./routes/groupMessages.js";
import chatSettingsRoutes from "./routes/chatSettings.js";
import linkPreviewRoutes from "./routes/linkPreview.js";
import { socketHandler } from "./socketHandler.js";
import { notFound, errorHandler } from "./middleware/errorMiddleware.js";

if (!process.env.JWT_SECRET) {
  console.error("Missing required JWT_SECRET environment variable. Refusing to start.");
  process.exit(1);
}
if (!process.env.MONGO_URI) {
  console.error("Missing required MONGO_URI environment variable. Refusing to start.");
  process.exit(1);
}
if (!process.env.MESSAGE_ENCRYPTION_KEY) {
  console.error(
    "Missing required MESSAGE_ENCRYPTION_KEY environment variable. Refusing to start.",
  );
  process.exit(1);
}

const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "https://ghostchitchatapp.netlify.app",
];

const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connected");
  } catch (error) {
    console.error("MongoDB connection error:", error);
    process.exit(1);
  }
};

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS,
    credentials: true,
  },
});

// Lets route handlers (e.g. group management) push live updates to
// connected clients without importing the socket module directly.
app.set("io", io);

app.use(
  cors({
    origin: ALLOWED_ORIGINS,
    credentials: true,
  }),
);
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/group-messages", groupMessageRoutes);
app.use("/api/chat-settings", chatSettingsRoutes);
app.use("/api/link-preview", linkPreviewRoutes);

app.use(notFound);
app.use(errorHandler);

socketHandler(io);

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});
