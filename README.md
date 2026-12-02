# GhostChitChat — Real-time Chat Application

A full-featured, real-time chat application built with React, Node.js, Socket.IO, and MongoDB — combining the core of WhatsApp, Slack, and Mattermost into one app: 1:1 and group messaging, voice/video calling, message encryption, mentions, disappearing messages, and granular privacy controls.

**Live demo:** https://ghostchitchatapp.netlify.app

![Light mode](<frontend/src/assets/Screenshot 2025-06-05 144523.png>)

## ✨ Features

### Messaging
- 1:1 and group chat with text, image, video, audio, and file messages
- Replies, reactions, message editing, delete-for-me / delete-for-everyone
- Message forwarding (including across private chats and groups), pinning, and starring
- A global, cross-chat "Starred Messages" view
- `@mention` autocomplete in both 1:1 and group chats, with highlighted mentions in the chat
- Link previews (title/description/image) for URLs shared in messages
- Disappearing messages (24h / 7d / 90d), per chat or per group, backed by a MongoDB TTL index
- Call history logged directly in the chat (missed / declined / completed, with duration) — like WhatsApp/Instagram

### Calling
- 1:1 voice and video calling over WebRTC, signaled through the existing Socket.IO connection (no third-party calling service)

### Real-time
- Instant message delivery, typing indicators, online/offline presence, read receipts (for both 1:1 and group chats)

### Authentication & Account
- Email/password signup and login, plus **Sign in with Google**
- Change password / set a password (for Google-only accounts), permanently delete account (with group-ownership handover so a group is never left without an admin)
- Rate-limited auth endpoints, JWT-based sessions verified on both REST and Socket.IO connections

### Privacy & Security
- Message content is encrypted at rest (AES-256-GCM) before it ever reaches the database
- Per-user privacy controls: who can see your last-seen/online status (everyone / contacts / nobody), and a reciprocal read-receipts toggle
- Block/unblock, mute, favorite, and report other users

### Groups
- Create groups, add/remove members, promote/demote admins, rename, and set a group photo
- Every membership/admin change syncs live to all connected members — no refresh needed

### Profile & UI
- Real avatar uploads (Cloudinary) or a generated-avatar picker, editable bio
- Dark/light mode, responsive layout, smooth animations

## 🚀 Tech Stack

**Frontend**
- React 18, Vite, React Router
- Tailwind CSS, Framer Motion
- Socket.IO Client, native WebRTC (`RTCPeerConnection`)
- `@react-oauth/google`

**Backend**
- Node.js, Express 5
- MongoDB with Mongoose (TTL indexes for disappearing messages)
- Socket.IO (JWT-authenticated handshake)
- Cloudinary (media & avatar storage)
- `google-auth-library` (Google Sign-In verification), `express-rate-limit`, `open-graph-scraper` (link previews)

## 📦 Project Structure

This is a two-service app — a separate Express/Socket.IO backend and a separate Vite/React frontend, not a single combined server.

```
GhostChitChat/
├── backend/   # Express API + Socket.IO server
└── frontend/  # React (Vite) single-page app
```

## 🛠️ Local Development

1. Clone the repository and install each side's dependencies separately:

   ```bash
   git clone https://github.com/RanjeetRaj444/GhostChitChat.git
   cd GhostChitChat

   cd backend && npm install
   cd ../frontend && npm install
   ```

2. Create `backend/.env`:

   ```env
   PORT=5000
   NODE_ENV=development
   CLIENT_URL=http://localhost:5173
   MONGO_URI=your_mongodb_connection_string
   JWT_SECRET=a_long_random_secret
   MESSAGE_ENCRYPTION_KEY=   # 32-byte AES-256 key, base64-encoded
   CLOUDINARY_CLOUD_NAME=
   CLOUDINARY_API_KEY=
   CLOUDINARY_API_SECRET=
   GOOGLE_CLIENT_ID=         # optional — omit to disable Google Sign-In
   ```

   Generate a `MESSAGE_ENCRYPTION_KEY` with:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

3. Create `frontend/.env`:

   ```env
   VITE_API_URL=http://localhost:5000
   VITE_GOOGLE_CLIENT_ID=    # same value as backend's GOOGLE_CLIENT_ID, optional
   ```

4. Run both servers (in two terminals):

   ```bash
   cd backend && npm run dev     # http://localhost:5000
   cd frontend && npm run dev    # http://localhost:5173
   ```

### Other scripts
- `backend`: `npm start` (production), `npm run dev` (nodemon)
- `frontend`: `npm run build` (production build), `npm run preview`, `npm run lint`

## 📱 Screenshots

### Light Mode
![Light mode](<frontend/src/assets/Screenshot 2025-06-05 144523.png>)

### Dark Mode
![Dark mode](<frontend/src/assets/Screenshot 2025-06-05 144344.png>)

## 🔒 Security

- Passwords hashed with bcrypt; message content encrypted at rest (AES-256-GCM)
- JWT-based authentication, verified on both REST requests and the Socket.IO handshake
- Rate limiting on authentication endpoints
- CORS restricted to an explicit origin allow-list
- Google Sign-In uses server-side ID token verification (`google-auth-library`)

**Note:** message encryption at rest protects against a database breach, but the server itself can still process message content to deliver it — this is not end-to-end encryption.

## 🤝 Contributing

1. Fork the repository
2. Create a new branch
3. Make your changes
4. Submit a pull request

## 📄 License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

## 👏 Acknowledgments

- [React](https://reactjs.org/)
- [Vite](https://vitejs.dev/)
- [Tailwind CSS](https://tailwindcss.com/)
- [Socket.IO](https://socket.io/)
- [MongoDB](https://www.mongodb.com/)
- [Cloudinary](https://cloudinary.com/)
