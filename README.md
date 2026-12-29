# SyncTroop v1.5

## What is Pomodoro?

The Pomodoro Technique is a time-management method that breaks work into focused intervals, usually 25 minutes long, separated by short breaks. After several focus cycles, you take a longer break. The idea is simple: work with intention, rest on purpose, and repeat.

SyncTroop builds on that idea by giving you two ways to work:

- Solo mode for personal focus sessions
- Group mode for shared rooms with live timer sync, tasks, presence, and chat

## What's new and improved in v1.5

### Interface and landing page

- Applied a Brutalist-inspired visual refresh with bold typography, crisp edges, strong borders, and hard shadows, then refined the colors to keep the interface balanced.
- Improved visible keyboard focus states and reduced-motion behavior.
- Refined the landing page with a clearer **Start / Join Group** action, benefit-focused feature descriptions, and a Pomodoro technique fact.
- Added responsive cursor-hover and button-press interactions.

### Group room

- Placed the shared timer beside the task board and the room space beside chat on larger screens; panels stack on smaller screens.
- Persisted timer durations with each room. The creator can change shared settings, which update the active phase and synchronize the new timer across room members.
- Delete the room and its embedded timer, tasks, member list, and chat history when its last connected member leaves or disconnects.

### Chat

- Press **Enter** to send and **Shift+Enter** to add a line break.
- Keep chat scrolling inside its own pane; incoming messages no longer move the whole page, and readers viewing older messages are not forced to the bottom.
- Added server send acknowledgements, visible error feedback, and draft preservation when sending fails or the connection is unavailable.
- Ignore duplicate or wrong-room messages and limit messages to 2,000 characters.

### Responsiveness and performance

- Chat scrolling is confined to the message pane and only follows new messages when the user is already near the bottom, avoiding unnecessary document-level scrolling.
- Duplicate-message filtering and the message-length limit keep chat updates and individual message payloads bounded.
- Timer synchronization and chat persistence update only the relevant room fields instead of loading and saving the entire room document. Already-authorized sockets also avoid repeating room-membership database reads for each chat or task event.
- Room bundle queries select the fields they need and use lean results to reduce document hydration work.
- These changes reduce database work on room operations, but a before-and-after response-time benchmark has not been run, so no numerical speed improvement is claimed; see [Testing and Performance](#testing-and-performance) for the available deployment measurements.

## About SyncTroop

SyncTroop is a collaborative Pomodoro app built with React, Vite, Node.js, Express, MongoDB, and Socket.IO. It combines a polished focus timer with realtime room coordination so individuals and teams can stay aligned around the same session.

## Features

### Solo mode

- Classic Pomodoro reverse countdown
- Adjustable focus, short break, and long break durations
- Automatic phase changes after each session
- Optional white noise
- Browser notifications for phase updates
- Local task list for personal planning

### Group mode

- Create or join a shared focus room with a room code
- Realtime synced timer for everyone in the room
- Shared task board with creator-controlled task assignment
- Live member presence and status updates
- Realtime room chat
- Socket-authenticated room access

### App experience

- Landing page with a clear Solo / Group entry point
- Global settings modal for timer preferences
- Responsive UI designed for desktop and mobile

## Tech Stack

- Frontend: React, Vite, React Router, Axios, Socket.IO client
- Backend: Node.js, Express, MongoDB, Mongoose, Socket.IO
- Styling: Tailwind CSS

## Project Structure

```text
SyncTroop/
├── client/                # React + Vite frontend
├── server/                # Express + Socket.IO backend
├── Documentation/         # Setup, deployment, and troubleshooting notes
├── render.yaml            # Render deployment configuration
└── README.md              # Project overview and setup guide
```

## Prerequisites

- Node.js 18+ recommended
- npm
- MongoDB locally or a MongoDB Atlas connection string

## Local Setup

### 1. Install dependencies

From the repository root:

```bash
cd server
npm install

cd ../client
npm install
```

### 2. Configure environment variables

The app is split into backend and frontend env files.

#### `server/.env`

```dotenv
PORT=3000
MONGO_URI=mongodb://localhost:27017/synctroop
JWT_SECRET=replace-with-a-strong-random-secret
CLIENT_URL=http://localhost:5173
CLIENT_URLS=http://localhost:5173
```

`CLIENT_URL` and `CLIENT_URLS` control which browser origins the backend accepts for CORS.

#### `client/.env`

```dotenv
VITE_API_URL=http://localhost:3000
VITE_SOCKET_URL=http://localhost:3000
```

These values point the frontend to the API and Socket.IO server during local development.

### 3. Start MongoDB

Run MongoDB locally, or point `MONGO_URI` to MongoDB Atlas.

### 4. Start the backend

```bash
cd server
npm run dev
```

### 5. Start the frontend

In a second terminal:

```bash
cd client
npm run dev
```

Open the app at the Vite URL shown in the terminal, usually `http://localhost:5173`.

## Available Scripts

### Backend

From `server/`:

- `npm run dev` - start the backend with nodemon
- `npm start` - start the backend in production mode

### Frontend

From `client/`:

- `npm run dev` - start the Vite dev server
- `npm run build` - build the frontend for production
- `npm run preview` - preview the production build locally
- `npm run lint` - run ESLint

## Environment Variables

### Backend

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | Yes | Port used by the Express and Socket.IO server |
| `MONGO_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Secret used to sign and verify auth tokens |
| `CLIENT_URL` | Yes | Primary frontend origin allowed by CORS |
| `CLIENT_URLS` | No | Additional comma- or space-separated frontend origins |
| `FRONTEND_URL` | No | Alternative single-origin CORS value supported by the code |
| `FRONTEND_URLS` | No | Alternative multi-origin CORS value supported by the code |

### Frontend

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | No | Backend API base URL |
| `VITE_SOCKET_URL` | No | Backend Socket.IO URL |

If `VITE_API_URL` and `VITE_SOCKET_URL` are omitted, the frontend falls back to the current origin in production and `http://localhost:3000` in development.

## How It Works

### Authentication

Users sign up or log in through the backend, which issues JWT-backed auth cookies and also returns a token for client-side storage.

### Solo flow

The solo page uses a local Pomodoro timer, local task state, and browser notifications to support individual focus sessions.

### Group flow

Group rooms are created through the REST API, then synchronized through Socket.IO so the timer, members, tasks, and chat stay in sync across participants.

## Testing and Performance

The following external deployment baseline was collected on 2026-12-29 using 10 backend health requests and 5 frontend requests. It is not a before-and-after comparison for v1.5.

| Check | Result | Response time |
| --- | --- | --- |
| Backend health, `https://synctroop.onrender.com/health` | 10/10 requests returned HTTP 200 | Median 714.3 ms; p95 1075.1 ms; range 432.7-2172.2 ms |
| Frontend root, `https://synctroop.vercel.app/` | 0/5 requests returned a successful response; all returned HTTP 404 | Median 394.7 ms; p95 444.3 ms; range 280.0-485.6 ms |

- The backend health endpoint returned HTTP 200 for all 10 requests. Its measured baseline was a median of **714.3 ms**, p95 of **1075.1 ms**, and observed range of **432.7-2172.2 ms**.
- The frontend root returned HTTP 404 for all 5 requests, so this check did not verify a working frontend deployment.
- No pre-v1.5 comparison is available; these measurements do not establish a performance improvement or regression.

Retest both links after the frontend deployment is corrected. To verify future performance changes, compare before-and-after results with the same sample size and record p50/p95 response times in milliseconds.

## Deployment

The repository includes [render.yaml](render.yaml) for Render deployment.

### Backend deployment values

- `NODE_ENV=production`
- `PORT=3000`
- `MONGO_URI` pointing to MongoDB Atlas
- `JWT_SECRET` set to a strong random value
- `CLIENT_URL` set to the deployed frontend origin

### Frontend deployment values

- `VITE_API_URL` set to the deployed backend URL
- `VITE_SOCKET_URL` set to the deployed backend URL

## Troubleshooting

### CORS issues

Make sure the frontend origin is included in `CLIENT_URL` or `CLIENT_URLS` in the backend env file.

### Socket connection failures

- Confirm the backend is running
- Verify `VITE_SOCKET_URL` points to the backend
- Check that the auth token is available in the browser storage after login

### MongoDB connection issues

- Confirm `MONGO_URI` is valid
- Check that MongoDB is reachable from the machine or hosting provider

## Production Links

- Backend: https://synctroop.onrender.com
- Frontend: https://synctroop.vercel.app/

## License

No license has been specified in the repository yet.