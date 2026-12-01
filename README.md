# Spades Royal — Live Table Portal

A real-time multiplayer Spades scoreboard, turn-by-turn bidding portal, and career win/loss tracker designed for 4 live players sitting around a physical card table.

## Features
- **Instant Phone Rooms & QR Invites**: Anyone can start a table on their phone and invite friends via scannable QR code or 4-character room code.
- **Spades Plus Felt Table**: Mahogany rail, switchable casino felt themes (Emerald, Royal Navy, Velvet Crimson), personal bottom-seat POV (your partner always sits across the top), animated event banners (*Nil Made!*, *Set!*, *Sandbagged!*, *10-for-200!*), and Web Audio SFX with mute toggle.
- **2v2 Partnerships & 4-Player Cutthroat**: Configurable target score (`250 / 300 / 500`), sandbag penalties (`-100 per 10 bags`), Nil (`±100`), Blind Nil (`±200`, optional trailing-only toggle), `10-for-200`, and minimum team bid.
- **Strict Clockwise Turn-by-Turn Bidding + 13-Trick Validation**: Rotating Dealer button, turn indicator, and end-of-hand trick entry that validates all 4 counts sum to `13`.
- **Host Superpowers**: Proxy entry/editing for any seat (dead-phone backup), Undo Last Bid, Undo Last Round, and 1-tap Rematch (keep teams or swap partners).
- **Quick Profiles + Career Stats & Game Night Sessions**: Zero-friction player profiles (name + emblem + optional 4-digit PIN), Tonight's Session standings, All-Time leaderboard, Nil/Blind Nil success rates, Times Set, Bags, 2v2 Partner Chemistry, and full round-by-round Game History.

## Running Locally (Zero Setup Preview Mode)
```bash
npm install
npm run dev
```
Without `.env` keys, the app runs in **Local Live Sync Mode** using `localStorage` + `BroadcastChannel`, so you can open multiple tabs to experience real-time multi-device sync immediately (or use the built-in **Fill Demo Players** & **Test POV** switcher).

## Free Always-On Cloud Hosting (Vercel + Supabase)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the Supabase **SQL Editor**, paste [`supabase/schema.sql`](./supabase/schema.sql), and click **Run**.
3. Copy your **Project URL** and **anon public key** from **Project Settings → API**.
4. Deploy this repo for free on **Vercel** or **Netlify** and set two environment variables:
   ```env
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-public-key
   ```
5. Open the deployed URL on your phone, start a table, and let your friends scan the QR code!
