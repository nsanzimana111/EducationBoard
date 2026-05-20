# Advanced Realtime Classroom Whiteboard

Full-stack collaborative whiteboard for online teaching and learning.

## Features

- Realtime Socket.io classroom rooms with presence, cursors, chat, permissions, and element sync
- React/Konva canvas with pencil, marker, highlighter, eraser, shapes, arrows, text, formulas, code blocks, laser pointer, zoom, pan, pages, layers, undo/redo
- MathLive equation entry, KaTeX rendering metadata, JSXGraph graph panel, and Rough.js/Fabric.js dependencies for advanced rendering extensions
- Teacher controls for read-only mode, student write access, locked board, hand raise, and spotlight
- Import images/SVG/PDF placeholder workflow, export PNG/JPG/SVG/PDF
- Voice tools through the browser SpeechRecognition and SpeechSynthesis APIs
- AI action panel ready to connect to your preferred model endpoint
- MySQL schema for persistent boards, sessions, elements, history, permissions, and recordings
- MySQL-backed login with seeded admin, teacher, and student roles

## Run

```bash
npm install
npm run dev
```

Client: `http://localhost:5173`

Server: `http://localhost:4000`

## Static / XAMPP

Build the frontend and serve `dist/` from Apache/XAMPP:

```bash
npm run build
```

The static build connects to the API/socket server at `http://localhost:4000` by default, so keep the Node server running with:

```bash
npm run server
```

To point a static build at another backend, set `window.EDBOARD_API_URL` in `index.html` before the app script, or build with `VITE_API_BASE_URL`.

## Database

Import `database/whiteboard_schema.sql` into MySQL/MariaDB. The server will continue in memory if the database is unavailable.

The server also creates the `users` and `whiteboards` tables on startup when MySQL is available, then seeds exactly the three supported roles. Admins can manage users from the in-app Admin tab.

| Role | Username | Password |
| --- | --- | --- |
| Admin | `admin` | `Admin@123` |
| Teacher | `teacher` | `Teacher@123` |
| Student | `student` | `Student@123` |
