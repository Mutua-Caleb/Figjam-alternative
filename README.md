# Figjam Alternative (Jamboard-style)

A lightweight collaborative whiteboard for up to **3 users** per room with:

- Realtime drawing sync (mouse + pen tablet via Pointer Events)
- Live stroke previews (so you can see marks while someone writes)
- Persistent board storage to disk (`data/boards.json`) in realtime
- Realtime PDF annotation layer shared in-room

## Run

```bash
npm install
npm start
```

Open `http://localhost:3000` in multiple browsers/tabs and join the same room.

## Notes

- Each room is capped at 3 connected users.
- Board data persists server-side and is reloaded on restart.
- PDF files are shared as base64 for quick prototype simplicity.
