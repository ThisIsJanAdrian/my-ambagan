"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { PostBill } from "@/app/(app)/home/post-bill";
import { RoomActions } from "@/app/(app)/room/room-actions";
import { failure, Icon, peso, Sheet, Skeleton, useCopy, useUi, type RoomCtx } from "@/app/ui";
import { stashInvite, takeInvite } from "@/app/invite";
import { SHARED } from "@/app/copy";
import { ROOM } from "@/app/(app)/room/copy";

type RoomRow = { id: string; creator_id: string; name: string | null; created_at: string };
type Overview = { room_id: string; net: number; action_count: number };
type Tab = "home" | "room" | "log" | "account";

const PULL_PX = 80;

/** What the tab pages need from the shell: the open Room, the Account, and the exits. */
type ShellCtx = { ctx: RoomCtx | null; username: string; email: string; onLoggedOut: () => void; onGone: () => void | Promise<void> };
const ShellContext = createContext<ShellCtx | null>(null);
export const useShell = () => useContext(ShellContext)!;

const TAB_PATH: Record<Tab, string> = { home: "/", room: "/room", log: "/log", account: "/account" };
const tabOf = (pathname: string): Tab => (["room", "log", "account"] as const).find((t) => pathname.startsWith(TAB_PATH[t])) ?? "home";

/** Signed-out visitors go to /login; otherwise the Shell around whichever tab the URL names. */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    // An old `/?join=<id>` link: hold the Room ID before any redirect to /login, and tidy the URL.
    const legacy = new URLSearchParams(window.location.search).get("join");
    if (legacy) {
      stashInvite(legacy);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      const name = userId ? (await supabase.from("accounts").select("username").eq("id", userId).maybeSingle()).data?.username : null;
      // No session, or signed up but no Username yet: the login screen resumes from there.
      if (cancelled) return;
      if (name) setUsername(name);
      else router.replace("/login");
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);
  if (!username) return <div className="column"><div className="content"><Skeleton rows={4} /></div></div>;
  return <Shell username={username} onLoggedOut={() => router.replace("/login")}>{children}</Shell>;
}

/** The Room's display name, falling back to its Room ID. */
const roomLabel = (room: RoomRow) => room.name ?? room.id;

/** Everything after login: the title bar, the four tabs, the + and the sheets that hang off them. */
function Shell({ username, onLoggedOut, children }: { username: string; onLoggedOut: () => void; children: ReactNode }) {
  const { toast, banner } = useUi();
  const router = useRouter();
  const pathname = usePathname();
  const tab = tabOf(pathname);
  // Callbacks below must not change when the URL does (the invite effect depends on them), so they read the path from a ref.
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const goHome = useCallback(() => {
    if (pathRef.current !== "/") router.push("/");
  }, [router]);
  const [me, setMe] = useState("");
  const [email, setEmail] = useState("");
  const [rooms, setRooms] = useState<RoomRow[] | null>(null);
  const [overview, setOverview] = useState<Record<string, Overview>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [invite, setInvite] = useState<{ id: string; error: string } | null>(null);
  const pullFrom = useRef<number | null>(null);
  const pullTo = useRef<number | null>(null);

  const current = rooms?.find((r) => r.id === currentId) ?? null;

  // Only the latest room_overview response counts, so a slow older one cannot overwrite newer figures.
  const overviewSeq = useRef(0);
  const loadOverview = useCallback(async () => {
    const seq = ++overviewSeq.current;
    const { data } = await supabase.rpc("room_overview");
    if (data && seq === overviewSeq.current) setOverview(Object.fromEntries((data as Overview[]).map((o) => [o.room_id, o])));
  }, []);

  /** Re-read my Rooms and which one login should return to. */
  const loadRooms = useCallback(async () => {
    const [{ data: auth }, { data: rows }, { data: last }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("rooms").select("id, creator_id, name, created_at").order("created_at", { ascending: false }),
      supabase.rpc("last_room"),
      loadOverview(),
    ]);
    setMe(auth.user?.id ?? "");
    setEmail(auth.user?.email ?? "");
    setRooms((rows as RoomRow[] | null) ?? []);
    return (last as string | null) ?? null;
  }, [loadOverview]);

  /** Back to the "No Room" screen after leaving, being removed, or a deleted Room. */
  const closeRoom = useCallback(async () => {
    const last = await loadRooms();
    setInvite(null);
    setCurrentId(last);
    goHome();
    setPosting(false);
  }, [loadRooms, goHome]);

  const openRoom = useCallback(async (id: string, message?: string) => {
    await loadRooms();
    setInvite(null);
    setCurrentId(id);
    goHome();
    setSwitching(false);
    banner(null);
    if (message) toast(message);
    // supabase-js calls are lazy: they only send when awaited, so a bare `void` here would never save anything.
    const { error } = await supabase.rpc("set_last_room", { p_room_id: id });
    if (error) banner(failure(error));
  }, [loadRooms, toast, banner, goHome]);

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
        await openRoom(id, result.outcome === "already_member" ? ROOM.alreadyIn : ROOM.joined);
      } else {
        setInvite({ id, error: error ? failure(error).message : (result?.message ?? ROOM.joinFailed) });
        setCurrentId(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadRooms, openRoom]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Keep the per-Room figures current as Home refreshes (loadRooms covers open, switch and leave).
  useEffect(() => {
    if (refreshKey > 0) void loadOverview();
  }, [refreshKey, loadOverview]);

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
          banner(SHARED.removedFromRoom);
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
    // Android can leave scrollY a fraction off zero at the top, so allow a pixel.
    pullFrom.current = !inScroller && window.scrollY <= 1 ? e.touches[0].clientY : null;
    pullTo.current = pullFrom.current;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (pullFrom.current !== null) pullTo.current = e.touches[0].clientY;
  };
  // Android may end a downward drag with touchcancel (the browser claims the scroll), so both ends count, using the last position seen.
  const onTouchEnd = (e: React.TouchEvent) => {
    const from = pullFrom.current;
    const to = e.changedTouches[0]?.clientY ?? pullTo.current;
    pullFrom.current = null;
    if (from !== null && to !== null && to - from > PULL_PX) refresh();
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

  const tabButton = (id: Tab, label: string, icon: "home" | "room" | "log" | "account") => (
    <Link href={TAB_PATH[id]} className="tab" aria-current={tab === id ? "page" : undefined}>
      <Icon name={icon} />
      {label}
    </Link>
  );
  const plus = (
    <button type="button" className="fab" aria-label="Post a Bill" onClick={() => setPosting(true)}>
      <Icon name="plus" />
    </button>
  );

  return (
    <div className="column" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
      {current && (
        <header className="titlebar">
          <button type="button" className="title-btn" aria-label={`Room ${roomLabel(current)}. Switch Room`} title="See rooms" onClick={() => setSwitching(true)}>
            <span>{roomLabel(current)}</span>
            <Icon name="chevron" />
          </button>
          <TitleActions roomId={current.id} />
        </header>
      )}

      <main>
        {!ctx && tab !== "account" ? (
          <NoRoom rooms={rooms} overview={overview} onOpen={openRoom} invite={invite} />
        ) : (
          <ShellContext.Provider value={{ ctx, username, email, onLoggedOut, onGone: closeRoom }}>{children}</ShellContext.Provider>
        )}
      </main>

      <nav className="bottombar" aria-label="Main">
        <div className="side-brand" aria-hidden="true">MyAmbagan</div>
        {tabButton("home", "Home", "home")}
        {hasRoom && tabButton("room", "Room", "room")}
        {hasRoom && <div className="fab-center">{plus}</div>}
        {hasRoom && tabButton("log", "Log", "log")}
        {tabButton("account", "Account", "account")}
      </nav>
      {hasRoom && <div className="fab-float">{plus}</div>}

      {posting && ctx && (
        <PostBill
          roomId={ctx.roomId}
          me={ctx.me}
          onClose={() => setPosting(false)}
          onPosted={() => {
            setPosting(false);
            goHome();
            toast(SHARED.billPosted);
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
                  <span className="row">
                    <RoomFigures o={overview[r.id]} />
                    {r.id === currentId && <span className="chip settled">Current</span>}
                  </span>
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
function NoRoom({ rooms, overview, onOpen, invite }: { rooms: RoomRow[]; overview: Record<string, Overview>; onOpen: (id: string, message?: string) => void | Promise<void>; invite: { id: string; error: string } | null }) {
  return (
    <div className="content">
      <div className="card">
        <h1>No Room</h1>
        <p className="muted">{SHARED.noRoomIntro}</p>
        <RoomActions key={invite?.id} onOpen={onOpen} invite={invite} />
      </div>
      {rooms.length > 0 && (
        <section className="card" aria-labelledby="your-rooms">
          <h2 id="your-rooms">Your Rooms</h2>
          <ul className="list">
            {rooms.map((r) => (
              <li key={r.id}>
                <button type="button" className="btn text block justify-between" onClick={() => void onOpen(r.id)}>
                  <span className="mono small">{roomLabel(r)}</span>
                  <RoomFigures o={overview[r.id]} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** My net and Needs-your-action count for one Room, as the switcher and the No Room list show them. */
function RoomFigures({ o }: { o?: Overview }) {
  if (!o) return null;
  return (
    <span className="small">
      <span className={o.net > 0 ? "pos" : o.net < 0 ? "neg" : "muted"}>{o.net > 0 ? "+" : o.net < 0 ? "−" : ""}{peso(Math.abs(o.net))}</span>
      {o.action_count > 0 && <span className="chip" aria-label={`${o.action_count} need your action`}>{o.action_count} to do</span>}
    </span>
  );
}

/** Copy the Room ID (shown on hover) or its Invite link without leaving the current tab. */
function TitleActions({ roomId }: { roomId: string }) {
  const { copyId, copyLink } = useCopy(roomId);
  return (
    <div className="row">
      <div className="reveal-slot">
        <button type="button" className="reveal-btn" aria-label="Copy room ID" title="Copy room ID" onClick={() => void copyId()}>
          <span className="reveal mono" aria-hidden="true">{roomId}</span>
          <Icon name="copy" />
        </button>
      </div>
      <button type="button" className="icon-btn" aria-label="Share invite link" title="Share invite link" onClick={() => void copyLink()}><Icon name="link" /></button>
    </div>
  );
}
