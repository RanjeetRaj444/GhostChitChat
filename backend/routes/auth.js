import express from "express";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { OAuth2Client } from "google-auth-library";
import User from "../models/User.js";
import Group from "../models/Group.js";
import GroupMessage from "../models/GroupMessage.js";
import { auth } from "../middleware/auth.js";
import { deleteFromCloudinary } from "../utils/cloudinary.js";

const router = express.Router();

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: "30d",
  });
};

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again later." },
});

const PASSWORD_POLICY = /^(?=.*[A-Za-z])(?=.*\d).{6,}$/;

const googleClient = process.env.GOOGLE_CLIENT_ID
  ? new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
  : null;

router.post("/register", authLimiter, async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res
        .status(400)
        .json({ message: "Username, email and password are required" });
    }

    if (!PASSWORD_POLICY.test(password)) {
      return res.status(400).json({
        message: "Password must be at least 6 characters and include a letter and a number",
      });
    }

    const user = new User({ username, email, password });
    await user.save();

    res.status(201).json({
      ...user.toJSON(),
      token: generateToken(user._id),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res
        .status(400)
        .json({ message: "Username or email already in use" });
    }
    if (error.name === "ValidationError") {
      return res.status(400).json({ message: error.message });
    }
    console.error("Registration error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/login", authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (!user.password) {
      return res.status(400).json({
        message: "This account uses Google sign-in. Please continue with Google.",
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    user.isOnline = true;
    user.lastSeen = Date.now();
    await user.save();

    res.json({
      ...user.toJSON(),
      token: generateToken(user._id),
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/google", authLimiter, async (req, res) => {
  try {
    if (!googleClient) {
      return res
        .status(503)
        .json({ message: "Google sign-in is not configured" });
    }

    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ message: "Missing Google credential" });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const { sub: googleId, email, name, picture } = payload;

    let user = await User.findOne({ googleId });

    if (!user) {
      user = await User.findOne({ email });
      if (user) {
        user.googleId = googleId;
      } else {
        let baseUsername = (email.split("@")[0] || name || "user")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 16) || "user";
        let username = baseUsername;
        let suffix = 0;
        while (await User.findOne({ username })) {
          suffix += 1;
          username = `${baseUsername}${suffix}`;
        }

        user = new User({
          username,
          email,
          googleId,
          avatar: picture,
        });
      }
    }

    user.isOnline = true;
    user.lastSeen = Date.now();
    await user.save();

    res.json({
      ...user.toJSON(),
      token: generateToken(user._id),
    });
  } catch (error) {
    console.error("Google login error:", error);
    res.status(401).json({ message: "Google sign-in failed" });
  }
});

router.get("/me", auth, async (req, res) => {
  try {
    res.json(req.user);
  } catch (error) {
    console.error("Get user error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.put("/change-password", auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || !PASSWORD_POLICY.test(newPassword)) {
      return res.status(400).json({
        message:
          "New password must be at least 6 characters and include a letter and a number",
      });
    }

    const user = req.user;

    if (user.password) {
      if (!currentPassword) {
        return res
          .status(400)
          .json({ message: "Current password is required" });
      }
      const isMatch = await user.comparePassword(currentPassword);
      if (!isMatch) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }
    }

    user.password = newPassword;
    await user.save();

    res.json({ message: "Password updated successfully" });
  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.delete("/account", auth, async (req, res) => {
  try {
    const userId = req.user._id;

    const groups = await Group.find({ members: userId });

    for (const group of groups) {
      group.members = group.members.filter(
        (m) => m.toString() !== userId.toString(),
      );
      group.admins = group.admins.filter(
        (a) => a.toString() !== userId.toString(),
      );

      if (group.members.length === 0) {
        // No one left in the group; delete it entirely.
        const messages = await GroupMessage.find({ group: group._id });
        for (const msg of messages) {
          if (msg.imageUrl) await deleteFromCloudinary(msg.imageUrl);
          if (msg.videoUrl) await deleteFromCloudinary(msg.videoUrl);
          if (msg.audioUrl) await deleteFromCloudinary(msg.audioUrl);
          if (msg.fileUrl) await deleteFromCloudinary(msg.fileUrl);
        }
        await GroupMessage.deleteMany({ group: group._id });
        if (group.avatar && !group.avatar.includes("ui-avatars.com")) {
          await deleteFromCloudinary(group.avatar);
        }
        await Group.findByIdAndDelete(group._id);
        continue;
      }

      const wasCreator = group.createdBy.toString() === userId.toString();

      // Ensure the group never ends up with zero admins, whether or not
      // the deleted user was the creator (e.g. a sole remaining admin who
      // was promoted but isn't the original creator).
      if (wasCreator || group.admins.length === 0) {
        const newOwnerId = group.admins[0] || group.members[0];
        if (wasCreator) {
          group.createdBy = newOwnerId;
        }
        if (!group.admins.some((a) => a.toString() === newOwnerId.toString())) {
          group.admins.push(newOwnerId);
        }
      }

      await group.save();
    }

    if (req.user.avatar && !req.user.avatar.includes("ui-avatars.com")) {
      await deleteFromCloudinary(req.user.avatar);
    }

    await User.findByIdAndDelete(userId);

    res.json({ message: "Account deleted successfully" });
  } catch (error) {
    console.error("Delete account error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/logout", auth, async (req, res) => {
  try {
    req.user.isOnline = false;
    req.user.lastSeen = Date.now();
    await req.user.save();
    res.json({ message: "Logged out successfully" });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
