"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Home } from "./home";
import { LogTab } from "./log-tab";
import { MoreTab } from "./more-tab";
import { PostBill } from "./post-bill";
import { RoomActions } from "./room-actions";
import { RoomTab } from "./room-tab";
import { failure, Icon, Sheet, Skeleton, useCopyShare, useUi, type RoomCtx } from "./ui";
import { takeInvite } from "./invite";

type RoomRow = { id: string; creator_id: string; name: string | null; created_at: string };
type Tab = "home" | "room" | "log" | "more";

const PULL_PX = 80;

/** The Room's display name, falling back to its Room ID. */
const roomLabel = (room: RoomRow) => room.name ?? room.id;

/** Everything after login: the title bar, the four tabs, the + and the sheets that hang off them. */
export function Shell({ username, onLoggedOut }: { username: string; onLoggedOut: () => void }) {
  const { toast, banner } = useUi();
  const [me, setMe] = useState("");
  const [email, setEmail] = useState("");
  const [rooms, setRooms] = useState<RoomRow[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [posting, setPosting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [invite, setInvite] = useState<{ id: string; error: string } | null>(null);
  const pullFrom = useRef<number | null>(null);

  const current = rooms?.find((r) => r.id === currentId) ?? null;

  /** Re-read my Rooms and which one login should return to. */
  const loadRooms = useCallback(async () => {
    const [{ data: auth }, { data: rows }, { data: last }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("rooms").select("id, creator_id, name, created_at").order("created_at", { ascending: false }),
      supabase.rpc("last_room"),
    ]);
    setMe(auth.user?.id ?? "");
    setEmail(auth.user?.email ?? "");
    setRooms((rows as RoomRow[] | null) ?? []);
    return (last as string | null) ?? null;
  }, []);

  /** Back to the "No Room" screen after leaving, being removed, or a deleted Room. */
  const closeRoom = useCallback(async () => {
    const last = await loadRooms();
    setInvite(null);
    setCurrentId(last);
    setTab("home");
    setPosting(false);
  }, [loadRooms]);

  const openRoom = useCallback(async (id: string, message?: string) => {
    await loadRooms();
    setInvite(null);
    setCurrentId(id);
    setTab("home");
    setSwitching(false);
    banner(null);
    if (message) toast(message);
    // supabase-js calls are lazy: they only send when awaited, so a bare `void` here would never save anything.
    const { error } = await supabase.rpc("set_last_room", { p_room_id: id });
    if (error) banner(failure(error));
  }, [loadRooms, toast, banner]);

  useEffect(() => {
    let cancelled = false;
    void loadRooms().then(async (last) => {
      if (cancelled) return;
      const id = takeInvite();
      if (!id) return setCurrentId(last);
      // An Invite link grants nothing beyond the Room ID: the usual join rules (Lock included) apply.
      const { data, error } = await supabase.rpc("join_room", { p_room_id: id });
      if (cancelled) return;
      const result = data?.[0];
      if (!error && result && ["joined", "rejoined", "already_member"].includes(result.outcome)) {
        await openRoom(id, result.outcome === "already_member" ? "You are already in this Room" : "Joined the Room");
      } else {
        setInvite({ id, error: error ? failure(error).message : (result?.message ?? "Could not join that Room.") });
        setCurrentId(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadRooms, openRoom]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Membership check: reads only my own row; a missing row means I was removed or the Room is gone.
  useEffect(() => {
    if (!currentId || !me) return;
    let cancelled = false;
    void supabase
      .from("room_members")
      .select("account_id")
      .eq("room_id", currentId)
      .eq("account_id", me)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error) return;
        if (!data) {
          banner("You are no longer in that Room (you were removed, or it was deleted). Create a Room or join one with its Room ID.");
          void closeRoom();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentId, me, refreshKey, banner, closeRoom]);

  // Another Member's action writes an Audit log entry; a burst of them triggers one debounced refresh.
  useEffect(() => {
    if (!currentId || !me) return;
    let connected = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`room-${currentId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "audit_log", filter: `room_id=eq.${currentId}` }, (payload) => {
        // My own actions already refresh explicitly.
        if ((payload.new as { actor_id?: string }).actor_id === me) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 500);
      })
      .subscribe((status) => {
        // A reconnect may have missed events: refetch once it is back.
        if (status === "SUBSCRIBED") {
          if (connected) refresh();
          connected = true;
        }
      });
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [currentId, me, refresh]);

  // Data refetches on open, live on Room events, when the tab regains focus (fallback if the subscription dropped) and on pull-to-refresh.
  useEffect(() => {
    let last = Date.now();
    // Skip the refetch when the page was hidden only briefly: each one re-downloads every list.
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 30_000) refresh();
      last = Date.now();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // Pull-to-refresh arms only for a touch on the page itself. Anything inside its own scroll container (a screen, a sheet,
  // the desktop Home columns) scrolls internally while window.scrollY stays 0, so a swipe there must not count as a pull.
  // On a phone the Home columns are plain page content, so they are found by their computed overflow, not by class.
  const onTouchStart = (e: React.TouchEvent) => {
    let el: Element | null = e.target as Element;
    let inScroller = false;
    for (; el && el !== document.body; el = el.parentElement) {
      const overflowY = getComputedStyle(el).overflowY;
      if (overflowY === "auto" || overflowY === "scroll") { inScroller = true; break; }
    }
    pullFrom.current = !inScroller && window.scrollY <= 0 ? e.touches[0].clientY : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const from = pullFrom.current;
    pullFrom.current = null;
    if (from !== null && e.changedTouches[0].clientY - from > PULL_PX) refresh();
  };

  if (rooms === null) {
    return (
      <div className="column"><div className="content"><Skeleton rows={4} /></div></div>
    );
  }

  const ctx: RoomCtx | null = current
    ? { roomId: current.id, me, myUsername: username, creatorId: current.creator_id, roomName: current.name, refreshKey, refresh, reloadRooms: loadRooms }
    : null;
  const hasRoom = Boolean(ctx);

  const tabButton = (id: Tab, label: string, icon: "home" | "room" | "log" | "more") => (
    <button type="button" className="tab" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
      <Icon name={icon} />
      {label}
    </button>
  );
  const plus = (
    <button type="button" className="fab" aria-label="Post a Bill" onClick={() => setPosting(true)}>
      <Icon name="plus" />
    </button>
  );

  return (
    <div className="column" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {current && (
        <header className="titlebar">
          <button type="button" className="title-btn" aria-label={`Room ${roomLabel(current)}. Switch Room`} onClick={() => setSwitching(true)}>
            <span>{roomLabel(current)}</span>
            <Icon name="chevron" />
          </button>
          <TitleActions roomId={current.id} />
        </header>
      )}

      <main>
        {tab === "more" ? (
          <MoreTab username={username} email={email} onLoggedOut={onLoggedOut} />
        ) : !ctx ? (
          <NoRoom rooms={rooms} onOpen={openRoom} invite={invite} />
        ) : tab === "home" ? (
          <Home key={ctx.roomId} ctx={ctx} />
        ) : tab === "room" ? (
          <RoomTab key={ctx.roomId} ctx={ctx} onGone={closeRoom} />
        ) : (
          <LogTab key={ctx.roomId} ctx={ctx} />
        )}
      </main>

      <nav className="bottombar" aria-label="Main">
        <div className="side-brand" aria-hidden="true">MyAmbagan</div>
        {tabButton("home", "Home", "home")}
        {hasRoom && tabButton("room", "Room", "room")}
        {hasRoom && <div className="fab-center">{plus}</div>}
        {hasRoom && tabButton("log", "Log", "log")}
        {tabButton("more", "More", "more")}
      </nav>
      {hasRoom && <div className="fab-float">{plus}</div>}

      {posting && ctx && (
        <PostBill
          roomId={ctx.roomId}
          me={ctx.me}
          onClose={() => setPosting(false)}
          onPosted={() => {
            setPosting(false);
            setTab("home");
            toast("Bill posted");
            refresh();
          }}
        />
      )}

      {switching && (
        <Sheet title="Your Rooms" onClose={() => setSwitching(false)}>
          <ul className="list">
            {rooms.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="btn text block justify-between"
                  aria-current={r.id === currentId ? "true" : undefined}
                  onClick={() => (r.id === currentId ? setSwitching(false) : void openRoom(r.id))}
                >
                  <span className="mono small">{roomLabel(r)}</span>
                  {r.id === currentId && <span className="chip settled">Current</span>}
                </button>
              </li>
            ))}
          </ul>
          <RoomActions onOpen={openRoom} />
        </Sheet>
      )}
    </div>
  );
}

/** Shown when the Account has no last-opened Room (none yet, kicked, left, or deleted). */
function NoRoom({ rooms, onOpen, invite }: { rooms: RoomRow[]; onOpen: (id: string, message?: string) => void | Promise<void>; invite: { id: string; error: string } | null }) {
  return (
    <div className="content">
      <div className="card">
        <h1>No Room</h1>
        <p className="muted">A Room is where a group keeps its Bills. Create one, or join a friend’s with its Room ID.</p>
        <RoomActions key={invite?.id} onOpen={onOpen} invite={invite} />
      </div>
      {rooms.length > 0 && (
        <section className="card" aria-labelledby="your-rooms">
          <h2 id="your-rooms">Your Rooms</h2>
          <ul className="list">
            {rooms.map((r) => (
              <li key={r.id}>
                <button type="button" className="btn text block justify-start" onClick={() => void onOpen(r.id)}>
                  <span className="mono small">{roomLabel(r)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Copy the Room ID or share its Invite link without leaving Home. */
function TitleActions({ roomId }: { roomId: string }) {
  const { copyId, share } = useCopyShare(roomId);
  return (
    <div className="row">
      <button type="button" className="icon-btn" aria-label="Copy Room ID" onClick={() => void copyId()}><Icon name="copy" /></button>
      <button type="button" className="icon-btn" aria-label="Share Invite link" onClick={() => void share()}><Icon name="share" /></button>
    </div>
  );
}
