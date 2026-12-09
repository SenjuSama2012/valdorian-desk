import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import "./App.css";
import { Home } from "./Home";
import { McpApprovalHost } from "./McpApprovalHost";
import { Shell } from "./Shell";

const FocusRoom = lazy(() =>
  import("./FocusRoom").then((m) => ({ default: m.FocusRoom })),
);
const BoardsRoom = lazy(() =>
  import("./boards/BoardsRoom").then((m) => ({ default: m.BoardsRoom })),
);
const Writer = lazy(() =>
  import("./Writer").then((m) => ({ default: m.Writer })),
);
const Reader = lazy(() =>
  import("./Reader").then((m) => ({ default: m.Reader })),
);
const ChatRoom = lazy(() =>
  import("./ChatRoom").then((m) => ({ default: m.ChatRoom })),
);
const Calendar = lazy(() =>
  import("./Calendar").then((m) => ({ default: m.Calendar })),
);
const SettingsRoom = lazy(() =>
  import("./SettingsRoom").then((m) => ({ default: m.SettingsRoom })),
);
const Themes = lazy(() =>
  import("./ThemesRoom").then((m) => ({ default: m.Themes })),
);

function RoomFallback() {
  return <div className="p-6 text-xs text-muted-foreground">Loading room…</div>;
}

function RoomRoute({ id }: { id: string }) {
  if (id === "home") {
    return <Home />;
  }
  return (
    <Suspense fallback={<RoomFallback />}>
      {id === "focus" ? (
        <FocusRoom />
      ) : id === "boards" ? (
        <BoardsRoom />
      ) : id === "writing-desk" ? (
        <Writer />
      ) : id === "library" ? (
        <Reader />
      ) : id === "chat" ? (
        <ChatRoom />
      ) : id === "calendar" ? (
        <Calendar />
      ) : id === "settings" ? (
        <SettingsRoom />
      ) : (
        <Themes />
      )}
    </Suspense>
  );
}

export default function App() {
  return (
    <>
      <McpApprovalHost />
      <Routes>
        <Route element={<Shell />}>
          <Route path="/" element={<RoomRoute id="home" />} />
          <Route path="/focus" element={<RoomRoute id="focus" />} />
          <Route path="/boards" element={<RoomRoute id="boards" />} />
          <Route path="/lyceum" element={<RoomRoute id="writing-desk" />} />
          <Route path="/writing-desk" element={<Navigate to="/lyceum" replace />} />
          <Route path="/library" element={<RoomRoute id="library" />} />
          <Route path="/chat" element={<RoomRoute id="chat" />} />
          <Route path="/calendar" element={<RoomRoute id="calendar" />} />
          <Route path="/settings" element={<RoomRoute id="settings" />} />
          <Route path="/themes" element={<RoomRoute id="themes" />} />
        </Route>
      </Routes>
    </>
  );
}
