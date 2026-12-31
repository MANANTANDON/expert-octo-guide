import Head from "next/head";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession, signOut } from "next-auth/react";
import Icon from "@/components/Icon";
import ChatList from "@/components/ChatList";
import Conversation from "@/components/Conversation";
import ComposeModal from "@/components/ComposeModal";
import { SignInScreen, SetupScreen, LoadingScreen } from "@/components/Screens";
import { CATEGORIES } from "@/lib/classify";
import {
  applyLocalReadState,
  clearReadStateIds,
  emptyReadState,
  markChatRead,
  markChatUnread,
  markMessagesRead,
  reconcileReadState,
  sanitiseReadState,
} from "@/lib/readState";
import { chatParticipantKey, forwardSubject, participantKey } from "@/lib/mime";
import { mergeChats } from "@/lib/mergeChats";

const PREFS_KEY = "mailchat-prefs-v1";
const READ_KEY_PREFIX = "mailchat-read-v1:";
const POLL_MS = 10_000;
const PUSH_POLL_MS = 1_500;
const POLL_MAX_MS = 5 * 60_000;

function loadPrefs() {
  try {
    return JSON.parse(window.localStorage.getItem(PREFS_KEY)) || {};
  } catch {
    return {};
  }
}

export default function Home({ configured, missing }) {
  const { data: session, status } = useSession();
  const [theme, setTheme] = useState("dark");
  const [view, setView] = useState("chats");
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [chats, setChats] = useState(null);
  const [chatsError, setChatsError] = useState(null);
  // Trash is fetched separately (Gmail hides it from normal listing) and
  // kept apart from the main list so polling can never bounce the user
  // out of the Trash view or resurrect a trashed chat in Chats.
  const [trashChats, setTrashChats] = useState(null);
  const [trashError, setTrashError] = useState(null);
  const [trashLoading, setTrashLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Pagination: Gmail page-token cursors for loading older mail on scroll.
  const [nextCursor, setNextCursor] = useState(null);
  const [trashNextCursor, setTrashNextCursor] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState({
    messages: null,
    loading: false,
    error: null,
  });
  const [pinned, setPinned] = useState([]);
  const [muted, setMuted] = useState([]);
  const [readState, setReadState] = useState(emptyReadState);
  const [toast, setToast] = useState(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [composeInitial, setComposeInitial] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [optimisticMessages, setOptimisticMessages] = useState([]);

  const accountEmail = session?.user?.email || null;
  const readStateLoadedFor = useRef(null);
  const historyIdRef = useRef(null);
  const chatsRef = useRef(null);
  const trashChatsRef = useRef(null);
  const viewRef = useRef("chats");
  const selectedIdRef = useRef(null);
  const detailIdsRef = useRef([]);
  const inFlightRef = useRef(false);
  const pollTimerRef = useRef(null);
  const pollDelayRef = useRef(PUSH_POLL_MS);
  const pushConfiguredRef = useRef(false);
  const toastTimerRef = useRef(null);
  const truncatedToastShownRef = useRef(false);
  // Label mutations in flight: silent polls defer while > 0 so a stale
  // fetch can't resurrect an archived/deleted/read chat mid-sync.
  const pendingMutationsRef = useRef(0);
  const readSyncInFlightRef = useRef(new Set());
  const ownSentIdsRef = useRef(new Set());

  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);
  useEffect(() => {
    trashChatsRef.current = trashChats;
  }, [trashChats]);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Theme + local prefs (pin/mute are device-local — honest state,
  // labelled as such in the UI; they move server-side with the DB phase).
  useEffect(() => {
    const prefs = loadPrefs();
    if (prefs.theme) setTheme(prefs.theme);
    if (Array.isArray(prefs.pinned)) setPinned(prefs.pinned);
    if (Array.isArray(prefs.muted)) setMuted(prefs.muted);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      const prefs = loadPrefs();
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ ...prefs, theme, pinned, muted }),
      );
    } catch {
      // Storage unavailable — prefs simply won't persist.
    }
  }, [theme, pinned, muted]);

  // Optimistic read-state layer, keyed by account. Gmail is the source
  // of truth (Phase 2 syncs for real); this only covers the instant
  // between opening a chat and Gmail's labels catching up.
  useEffect(() => {
    if (!accountEmail || readStateLoadedFor.current === accountEmail) return;
    readStateLoadedFor.current = accountEmail;
    try {
      const stored = window.localStorage.getItem(
        READ_KEY_PREFIX + accountEmail,
      );
      setReadState(sanitiseReadState(stored ? JSON.parse(stored) : null));
    } catch {
      setReadState(emptyReadState());
    }
  }, [accountEmail]);

  useEffect(() => {
    if (!accountEmail || readStateLoadedFor.current !== accountEmail) return;
    try {
      window.localStorage.setItem(
        READ_KEY_PREFIX + accountEmail,
        JSON.stringify(readState),
      );
    } catch {
      // Storage unavailable/full — read state simply won't persist.
    }
  }, [readState, accountEmail]);

  // Instant paint: restore last loaded chats from this device while the
  // fresh fetch runs behind them (Gmail does the same trick).
  useEffect(() => {
    if (!accountEmail || chatsRef.current) return;
    try {
      const cached = JSON.parse(
        window.localStorage.getItem("mailchat-cache-v1:" + accountEmail) ||
          "null",
      );
      if (cached?.chats?.length) setChats(cached.chats);
    } catch {
      /* no cache — normal loading screen */
    }
  }, [accountEmail]);

  useEffect(() => {
    if (!accountEmail || !chats?.length) return;
    try {
      window.localStorage.setItem(
        "mailchat-cache-v1:" + accountEmail,
        JSON.stringify({ chats: chats.slice(0, 400), savedAt: Date.now() }),
      );
    } catch {
      /* storage full — cache is best-effort */
    }
  }, [chats, accountEmail]);

  const showToast = useCallback((message, action = null) => {
    setToast({ message, ...action });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => setToast(null),
      action ? 8000 : 3600,
    );
  }, []);

  const loadDetail = useCallback(async (chat, { silent = false } = {}) => {
    const ids = chat.messageIds.slice(-100);
    if (!silent) setDetail({ messages: null, loading: true, error: null });
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(data.message || "Could not load this chat.");
      // Ignore stale responses if the user switched chats meanwhile.
      if (selectedIdRef.current !== chat.id) return;
      detailIdsRef.current = data.messages.map((m) => m.id);
      // Server copy arrived → drop the optimistic twin.
      setOptimisticMessages((current) =>
        current.filter(
          (m) => !m.serverId || !detailIdsRef.current.includes(m.serverId),
        ),
      );
      setDetail((current) => {
        const currentIds = (current.messages || []).map((m) => m.id).join(",");
        const nextIds = data.messages.map((m) => m.id).join(",");
        // Silent refresh with nothing new: keep identity, no re-render churn.
        if (silent && currentIds === nextIds) return current;
        return { messages: data.messages, loading: false, error: null };
      });
    } catch (error) {
      if (selectedIdRef.current !== chat.id) return;
      if (!silent) {
        setDetail({ messages: null, loading: false, error: error.message });
      }
    }
  }, []);

  /**
   * Fetch the chat list. Silent mode (auto-refresh) never replaces content
   * with a skeleton, preserves selection/search/category/scroll (state is
   * untouched, list DOM keys are stable), defers while a label mutation
   * is syncing, and refetches the open chat's detail only if it gained
   * messages. Returns the chats array on success, false/true otherwise.
   */
  const loadChats = useCallback(
    async ({ silent = false } = {}) => {
      if (inFlightRef.current) return false;
      if (silent && pendingMutationsRef.current > 0) return true; // defer to next poll
      inFlightRef.current = true;
      if (!silent) {
        setRefreshing(true);
        setChatsError(null);
      }
      try {
        const response = await fetch(
          silent ? "/api/chats?limit=80" : "/api/chats",
        );
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) {
          if (!silent || !chatsRef.current) setChatsError("session");
          return false;
        }
        if (!response.ok)
          throw new Error(data.message || "Could not load your mail.");

        const previous = chatsRef.current;
        const previousIds = new Set(
          (previous || []).flatMap((chat) => chat.messageIds),
        );
        const newIds = data.chats
          .flatMap((chat) => chat.messageIds)
          .filter(
            (id) => !previousIds.has(id) && !ownSentIdsRef.current.has(id),
          );

        historyIdRef.current = data.historyId || historyIdRef.current;
        setNextCursor((cursor) => cursor || data.nextCursor || null);
        setChats((current) => {
          if (silent && current) return mergeChats(current, data.chats);
          if (!current || !data.oldestInternalDate) return data.chats;
          // Keep chats loaded from older pages (entirely older than this
          // fresh page) so a silent refresh doesn't throw them away.
          const olderOnly = current.filter(
            (chat) => chat.lastActivity < data.oldestInternalDate,
          );
          return olderOnly.length
            ? mergeChats(data.chats, olderOnly)
            : data.chats;
        });
        setChatsError(null);
        // Gmail wins: drop local read entries it has caught up with.
        setReadState((state) => reconcileReadState(state, data.chats));

        if (data.truncated && !truncatedToastShownRef.current) {
          truncatedToastShownRef.current = true;
          showToast("Showing recent mail — scroll down to load older chats.");
        }

        if (silent && previous && newIds.length > 0) {
          const openChat = data.chats.find(
            (chat) => chat.id === selectedIdRef.current,
          );
          const openGained =
            openChat && openChat.messageIds.some((id) => newIds.includes(id));
          if (!openGained) showToast("New mail arrived");
        }

        // Open chat gained messages → append them via a silent detail fetch.
        const openChat = data.chats.find(
          (chat) => chat.id === selectedIdRef.current,
        );
        if (
          openChat &&
          openChat.messageIds.some((id) => !detailIdsRef.current.includes(id))
        ) {
          loadDetail(openChat, { silent: true });
        }
        return data.chats;
      } catch (error) {
        if (!silent || !chatsRef.current) {
          setChatsError(error.message || "Could not load your mail.");
        }
        return false;
      } finally {
        inFlightRef.current = false;
        if (!silent) setRefreshing(false);
      }
    },
    [loadDetail, showToast],
  );

  const loadTrash = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setTrashLoading(true);
      setTrashError(null);
    }
    try {
      const response = await fetch("/api/chats?view=trash");
      const data = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(data.message || "Could not load trash.");
      setTrashNextCursor((cursor) => cursor || data.nextCursor || null);
      setTrashChats((current) => {
        if (!current || !data.oldestInternalDate) return data.chats;
        const olderOnly = current.filter(
          (chat) => chat.lastActivity < data.oldestInternalDate,
        );
        return olderOnly.length
          ? mergeChats(data.chats, olderOnly)
          : data.chats;
      });
      setTrashError(null);
      return data.chats;
    } catch (error) {
      if (!silent || !trashChatsRef.current) {
        setTrashError(error.message || "Could not load trash.");
      }
      return false;
    } finally {
      if (!silent) setTrashLoading(false);
    }
  }, []);

  // Load the next older page (300 more mails) for the current list.
  const loadOlder = useCallback(async () => {
    if (loadingOlderRef.current) return;
    const inTrash = viewRef.current === "trash";
    const cursor = inTrash ? trashNextCursor : nextCursor;
    if (!cursor) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const params = new URLSearchParams({ cursor });
      if (inTrash) params.set("view", "trash");
      const response = await fetch(`/api/chats?${params}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(data.message || "Could not load older mail.");
      if (inTrash) {
        setTrashNextCursor(data.nextCursor || null);
        setTrashChats((current) => mergeChats(current || [], data.chats));
      } else {
        setNextCursor(data.nextCursor || null);
        setChats((current) => mergeChats(current || [], data.chats));
      }
    } catch (error) {
      showToast(error.message || "Could not load older mail.");
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [nextCursor, trashNextCursor, showToast]);

  // Register/renew the Gmail Pub/Sub watch once per session (instant mail).
  useEffect(() => {
    if (status !== "authenticated") return;
    fetch("/api/watch", { method: "POST" }).catch(() => {});
  }, [status]);

  // Fetch Trash when the view opens (and keep it fresh on later visits).
  useEffect(() => {
    if (view === "trash" && status === "authenticated") {
      loadTrash({ silent: trashChatsRef.current !== null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, status]);

  // --- Auto-refresh polling -------------------------------------------------
  // Every 30s while the tab is visible: one light /api/check call; the full
  // chat list is refetched only when the mailbox historyId moved. Pauses
  // when hidden, refreshes immediately on focus/visible, backs off on
  // errors (30s → 60s → … → 5min cap), never overlaps itself.
  const pollOnce = useCallback(async () => {
    if (document.visibilityState !== "visible") return true;
    try {
      // Instant path: a Pub/Sub push event may already be waiting.
      const pushRes = await fetch("/api/push-check").catch(() => null);
      if (pushRes?.ok) {
        const push = await pushRes.json().catch(() => ({}));
        pushConfiguredRef.current = Boolean(push.configured);
        if (push.configured) {
          if (!push.historyId || push.historyId === historyIdRef.current)
            return true;
          const ok = await loadChats({ silent: true });
          if (viewRef.current === "trash" || trashChatsRef.current !== null) {
            loadTrash({ silent: true });
          }
          return ok;
        }
      }
      const response = await fetch("/api/check");
      if (response.status === 401) {
        if (!chatsRef.current) setChatsError("session");
        return false;
      }
      if (!response.ok) return false;
      const data = await response.json().catch(() => ({}));
      if (!data.historyId || data.historyId === historyIdRef.current) {
        return true; // Nothing changed — no full fetch, no flicker.
      }
      const ok = await loadChats({ silent: true });
      // Keep Trash in step too, without ever switching the user's view.
      if (viewRef.current === "trash" || trashChatsRef.current !== null) {
        loadTrash({ silent: true });
      }
      return ok;
    } catch {
      return false;
    }
  }, [loadChats, loadTrash]);

  const schedulePoll = useCallback(
    function schedule() {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = window.setTimeout(async () => {
        const ok = await pollOnce();
        pollDelayRef.current = ok
          ? pushConfiguredRef.current
            ? PUSH_POLL_MS
            : POLL_MS
          : Math.min(pollDelayRef.current * 2, POLL_MAX_MS);
        schedule();
      }, pollDelayRef.current);
    },
    [pollOnce],
  );

  const refreshNow = useCallback(
    async ({ manual = false } = {}) => {
      pollDelayRef.current = pushConfiguredRef.current ? PUSH_POLL_MS : POLL_MS;
      const ok = manual ? await loadChats() : await pollOnce();
      if (manual && viewRef.current === "trash") loadTrash();
      if (!ok) pollDelayRef.current = Math.min(POLL_MS * 2, POLL_MAX_MS);
      schedulePoll();
    },
    [loadChats, loadTrash, pollOnce, schedulePoll],
  );

  useEffect(() => {
    if (status !== "authenticated") return undefined;
    if (chatsRef.current === null) {
      loadChats().then(() => schedulePoll());
    } else {
      schedulePoll();
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshNow();
    };
    const onFocus = () => refreshNow();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(pollTimerRef.current);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
    // Run once per sign-in; refreshNow/loadChats are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // --- Gmail mutations (optimistic UI, rollback + toast on failure) --------
  const modify = useCallback(async (action, ids) => {
    if (!ids?.length) return { ok: true };
    pendingMutationsRef.current += 1;
    try {
      const response = await fetch("/api/modify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return { ok: false, code: data.error, message: data.message };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        message: "Network error — change not synced to Gmail.",
      };
    } finally {
      pendingMutationsRef.current -= 1;
    }
  }, []);

  const syncErrorToast = useCallback(
    (result, fallback) => {
      showToast(
        result.code === "insufficient_scope"
          ? "Sign out and sign in again to approve MailChat's new Gmail permission."
          : result.message || fallback,
      );
    },
    [showToast],
  );

  const updateChat = useCallback((chatId, patch) => {
    setChats((current) =>
      (current || []).map((chat) =>
        chat.id === chatId
          ? { ...chat, ...(typeof patch === "function" ? patch(chat) : patch) }
          : chat,
      ),
    );
  }, []);

  // Mark IDs read in Gmail. Caller has already cleared the badge locally;
  // on failure the local layer rolls back so the badge honestly returns.
  const syncRead = useCallback(
    async (ids) => {
      const fresh = (ids || []).filter(
        (id) => !readSyncInFlightRef.current.has(id),
      );
      if (!fresh.length) return;
      fresh.forEach((id) => readSyncInFlightRef.current.add(id));
      const result = await modify("read", fresh);
      fresh.forEach((id) => readSyncInFlightRef.current.delete(id));
      if (result.ok) {
        setChats((current) =>
          (current || []).map((chat) => {
            const unreadMessageIds = (chat.unreadMessageIds || []).filter(
              (id) => !fresh.includes(id),
            );
            return unreadMessageIds.length ===
              (chat.unreadMessageIds || []).length
              ? chat
              : {
                  ...chat,
                  unreadMessageIds,
                  unreadCount: unreadMessageIds.length,
                };
          }),
        );
      } else {
        setReadState((state) => clearReadStateIds(state, fresh));
        syncErrorToast(result, "Couldn't mark as read in Gmail.");
      }
    },
    [modify, syncErrorToast],
  );

  const handleMarkRead = useCallback(
    (chat) => {
      setReadState((state) => markChatRead(state, chat));
      syncRead(chat.unreadMessageIds);
    },
    [syncRead],
  );

  const handleMarkUnread = useCallback(
    async (chat) => {
      setReadState((state) => markChatUnread(state, chat));
      const id = chat.lastIncomingId;
      if (!id) return;
      const result = await modify("unread", [id]);
      if (result.ok) {
        updateChat(chat.id, (current) => {
          const unreadMessageIds = [
            ...new Set([...(current.unreadMessageIds || []), id]),
          ];
          return { unreadMessageIds, unreadCount: unreadMessageIds.length };
        });
      } else {
        setReadState((state) => clearReadStateIds(state, [id]));
        syncErrorToast(result, "Couldn't mark as unread in Gmail.");
      }
    },
    [modify, syncErrorToast, updateChat],
  );

  const handleArchive = useCallback(
    async (chat) => {
      const snapshot = chatsRef.current;
      updateChat(chat.id, { archived: true, inboxMessageIds: [] });
      const result = await modify(
        "archive",
        chat.inboxMessageIds?.length ? chat.inboxMessageIds : chat.messageIds,
      );
      if (result.ok) {
        showToast("Chat archived", {
          actionLabel: "Undo",
          onAction: () => handleUnarchiveRef.current?.(chat),
        });
      } else {
        setChats(snapshot);
        syncErrorToast(result, "Couldn't archive in Gmail.");
      }
    },
    [modify, showToast, syncErrorToast, updateChat],
  );

  const handleUnarchive = useCallback(
    async (chat) => {
      const snapshot = chatsRef.current;
      updateChat(chat.id, { archived: false });
      // Unarchive re-adds INBOX to incoming mail only, never sent copies.
      const result = await modify(
        "unarchive",
        chat.incomingMessageIds?.length
          ? chat.incomingMessageIds
          : chat.messageIds,
      );
      if (result.ok) {
        showToast("Chat moved back to your inbox", {
          actionLabel: "Undo",
          onAction: () => handleArchive(chat),
        });
      } else {
        setChats(snapshot);
        syncErrorToast(result, "Couldn't unarchive in Gmail.");
      }
    },
    [handleArchive, modify, showToast, syncErrorToast, updateChat],
  );
  const handleUnarchiveRef = useRef(null);
  handleUnarchiveRef.current = handleUnarchive;

  const handleStar = useCallback(
    async (chat) => {
      const snapshot = chatsRef.current;
      const id = chat.lastMessage.id;
      updateChat(chat.id, { starred: true, starredMessageIds: [id] });
      const result = await modify("star", [id]);
      if (!result.ok) {
        setChats(snapshot);
        syncErrorToast(result, "Couldn't star in Gmail.");
      }
    },
    [modify, syncErrorToast, updateChat],
  );

  const handleUnstar = useCallback(
    async (chat) => {
      const snapshot = chatsRef.current;
      updateChat(chat.id, { starred: false, starredMessageIds: [] });
      const result = await modify(
        "unstar",
        chat.starredMessageIds?.length
          ? chat.starredMessageIds
          : [chat.lastMessage.id],
      );
      if (!result.ok) {
        setChats(snapshot);
        syncErrorToast(result, "Couldn't unstar in Gmail.");
      }
    },
    [modify, syncErrorToast, updateChat],
  );

  const handleDeleteConfirmed = useCallback(
    async (chat) => {
      setDeleteTarget(null);
      const snapshot = chatsRef.current;
      setChats((current) =>
        (current || []).filter((entry) => entry.id !== chat.id),
      );
      if (selectedIdRef.current === chat.id) {
        setSelectedId(null);
        selectedIdRef.current = null;
        setMobileChatOpen(false);
        setDetail({ messages: null, loading: false, error: null });
      }
      const result = await modify("trash", chat.messageIds);
      if (result.ok) {
        // The deleted chat now belongs in Trash — refresh that list.
        if (trashChatsRef.current !== null) loadTrash({ silent: true });
        showToast(
          `Chat deleted — ${chat.messageCount} mail${chat.messageCount === 1 ? "" : "s"} moved to Trash`,
          {
            actionLabel: "Undo",
            onAction: async () => {
              const undo = await modify("untrash", chat.messageIds);
              if (undo.ok) {
                setChats(snapshot);
                loadChats({ silent: true });
              } else {
                syncErrorToast(undo, "Couldn't undo the delete.");
              }
            },
          },
        );
      } else {
        setChats(snapshot);
        syncErrorToast(result, "Couldn't delete in Gmail.");
      }
    },
    [loadChats, loadTrash, modify, showToast, syncErrorToast],
  );

  // Restore a trashed chat: untrash all its mail, leave Trash, return to
  // the main list. Optimistic with rollback; no permanent delete exists.
  const handleRestoreChat = useCallback(
    async (chat) => {
      const snapshot = trashChatsRef.current;
      setTrashChats((current) =>
        (current || []).filter((entry) => entry.id !== chat.id),
      );
      if (selectedIdRef.current === chat.id) {
        setSelectedId(null);
        selectedIdRef.current = null;
        setMobileChatOpen(false);
        setDetail({ messages: null, loading: false, error: null });
      }
      const ids = chat.trashedMessageIds?.length
        ? chat.trashedMessageIds
        : chat.messageIds;
      const result = await modify("untrash", ids);
      if (result.ok) {
        showToast("Chat restored from Trash");
        loadChats({ silent: true });
        loadTrash({ silent: true });
      } else {
        setTrashChats(snapshot);
        syncErrorToast(result, "Couldn't restore from Trash.");
      }
    },
    [loadChats, loadTrash, modify, showToast, syncErrorToast],
  );

  // --- Sending ---------------------------------------------------------------
  const postSend = useCallback(async (payload) => {
    try {
      const response = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: payload.to,
          cc: payload.cc,
          subject: payload.subject,
          text: payload.text,
          attachments: payload.attachments,
          threadId: payload.threadId || null,
          inReplyTo: payload.inReplyTo || "",
          references: payload.references || "",
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return { ok: false, code: data.error, message: data.message };
      }
      return { ok: true, id: data.id, threadId: data.threadId };
    } catch {
      return { ok: false, message: "Network error — mail not sent." };
    }
  }, []);

  const deliverOptimistic = useCallback(
    async (tempId, payload) => {
      const result = await postSend(payload);
      if (result.ok) {
        ownSentIdsRef.current.add(result.id);
        setOptimisticMessages((current) =>
          current.map((m) =>
            m.id === tempId ? { ...m, status: "sent", serverId: result.id } : m,
          ),
        );
        // Reconcile with Gmail's copy (also refreshes the chat preview).
        loadChats({ silent: true });
      } else {
        setOptimisticMessages((current) =>
          current.map((m) =>
            m.id === tempId
              ? {
                  ...m,
                  status: "failed",
                  error:
                    result.code === "insufficient_scope"
                      ? "Not sent — sign out and sign in again to approve sending."
                      : result.message || "Couldn't send.",
                }
              : m,
          ),
        );
      }
      return result;
    },
    [loadChats, postSend],
  );

  const handleSendInChat = useCallback(
    ({ chat, ...payload }) => {
      const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const optimistic = {
        id: tempId,
        chatId: chat.id,
        optimistic: true,
        status: "sending",
        serverId: null,
        fromSelf: true,
        from: { name: "You", email: accountEmail || "" },
        to: payload.to,
        cc: payload.cc,
        subject: payload.subject,
        text: payload.text,
        html: "",
        snippet: payload.text.slice(0, 120),
        internalDate: Date.now(),
        labelIds: ["SENT"],
        attachments: (payload.attachments || []).map((file) => ({
          filename: file.filename,
          mimeType: file.mimeType,
          size: file.size,
        })),
        payload,
      };
      setOptimisticMessages((current) => [...current, optimistic]);
      // Bump the chat preview immediately; the silent refresh reconciles.
      updateChat(chat.id, (current) => ({
        lastActivity: optimistic.internalDate,
        messageCount: current.messageCount + 1,
        lastMessage: {
          id: tempId,
          snippet: optimistic.snippet,
          subject: payload.subject,
          fromSelf: true,
          fromName: "You",
          internalDate: optimistic.internalDate,
        },
      }));
      deliverOptimistic(tempId, payload);
    },
    [accountEmail, deliverOptimistic, updateChat],
  );

  const handleRetrySend = useCallback(
    (message) => {
      setOptimisticMessages((current) =>
        current.map((m) =>
          m.id === message.id ? { ...m, status: "sending", error: null } : m,
        ),
      );
      deliverOptimistic(message.id, message.payload);
    },
    [deliverOptimistic],
  );

  const handleDeleteDraft = useCallback((message) => {
    setOptimisticMessages((current) =>
      current.filter((m) => m.id !== message.id),
    );
  }, []);

  const handleComposeSend = useCallback(
    async (payload) => {
      const result = await postSend(payload);
      if (!result.ok) {
        syncErrorToast(result, "Couldn't send the mail.");
        return false;
      }
      ownSentIdsRef.current.add(result.id);
      showToast("Mail sent");
      const fresh = await loadChats({ silent: true });
      const list = Array.isArray(fresh) ? fresh : chatsRef.current || [];
      const key = participantKey(
        [...payload.to, ...payload.cc].map((person) => person.email),
        accountEmail,
      );
      const chat = list.find(
        (entry) => chatParticipantKey(entry, accountEmail) === key,
      );
      if (chat) {
        setView("chats");
        handleSelectRef.current?.(chat);
      }
      return true;
    },
    [accountEmail, loadChats, postSend, showToast, syncErrorToast],
  );

  const handleForward = useCallback(
    (message) => {
      const from = message.from?.name
        ? `${message.from.name} <${message.from.email}>`
        : message.from?.email || "";
      const body = [
        "",
        "",
        "---------- Forwarded message ---------",
        `From: ${from}`,
        `Date: ${new Date(message.internalDate).toLocaleString()}`,
        `Subject: ${message.subject || "(no subject)"}`,
        "",
        message.text || message.snippet || "",
      ].join("\n");
      if (message.attachments?.length) {
        showToast(
          "Forwarding the text only — attachments aren't carried over yet.",
        );
      }
      setComposeInitial({
        title: "Forward mail",
        to: [],
        cc: [],
        subject: forwardSubject(message.subject),
        body,
      });
    },
    [showToast],
  );

  // --- Derived state --------------------------------------------------------
  const effectiveChats = useMemo(
    () => (chats ? applyLocalReadState(chats, readState) : null),
    [chats, readState],
  );

  const selectedChat = useMemo(
    () =>
      (effectiveChats || []).find((chat) => chat.id === selectedId) ||
      (trashChats || []).find((chat) => chat.id === selectedId) ||
      null,
    [effectiveChats, trashChats, selectedId],
  );
  const selectedInTrash = Boolean(
    selectedChat &&
    view === "trash" &&
    (trashChats || []).some((chat) => chat.id === selectedChat.id),
  );

  const handleSelect = useCallback(
    (chat) => {
      setSelectedId(chat.id);
      selectedIdRef.current = chat.id;
      setMobileChatOpen(true);
      if (!chat.trashed) {
        // Opening a chat reads it: badge clears instantly (local layer),
        // then syncs to Gmail so Gmail itself shows it read too.
        // Trashed chats are read-only here — no label changes until restored.
        setReadState((state) => markChatRead(state, chat));
        syncRead(chat.unreadMessageIds);
      }
      loadDetail(chat);
    },
    [loadDetail, syncRead],
  );
  const handleSelectRef = useRef(null);
  handleSelectRef.current = handleSelect;

  // New messages seen in the open chat (auto-scrolled to / pill tapped).
  const handleMessagesSeen = useCallback(
    (ids) => {
      if (!ids.length) return;
      setReadState((state) => markMessagesRead(state, ids));
      const openChat = (chatsRef.current || []).find(
        (chat) => chat.id === selectedIdRef.current,
      );
      const serverUnread = new Set(openChat?.unreadMessageIds || []);
      syncRead(ids.filter((id) => serverUnread.has(id)));
    },
    [syncRead],
  );

  const categoryDots = useMemo(() => {
    const dots = { All: false };
    for (const name of CATEGORIES) dots[name] = false;
    for (const chat of effectiveChats || []) {
      if (chat.unreadCount > 0 && !chat.archived) {
        dots.All = true;
        dots[chat.category] = true;
      }
    }
    return dots;
  }, [effectiveChats]);

  const totalUnread = useMemo(
    () =>
      (effectiveChats || [])
        .filter((chat) => !chat.archived)
        .reduce((sum, chat) => sum + chat.unreadCount, 0),
    [effectiveChats],
  );

  // Restrained new-mail indicator: unread count in the tab title.
  useEffect(() => {
    document.title =
      totalUnread > 0
        ? `(${totalUnread}) MailChat — your Gmail, as chats`
        : "MailChat — your Gmail, as chats";
  }, [totalUnread]);

  const visibleChats = useMemo(() => {
    let list = effectiveChats || [];
    if (view === "trash") list = trashChats || [];
    else if (view === "archived") list = list.filter((chat) => chat.archived);
    else if (view === "starred")
      list = list.filter((chat) => chat.starred && !chat.archived);
    else {
      list = list.filter((chat) => !chat.archived);
      if (category !== "All")
        list = list.filter((chat) => chat.category === category);
    }
    const query = search.trim().toLowerCase();
    if (query) list = list.filter((chat) => chat.searchText.includes(query));
    // Pinned first (device-local), then latest activity (already sorted).
    return [...list].sort((a, b) => {
      const pinDiff =
        Number(pinned.includes(b.id)) - Number(pinned.includes(a.id));
      return pinDiff !== 0 ? pinDiff : b.lastActivity - a.lastActivity;
    });
  }, [effectiveChats, trashChats, view, category, search, pinned]);

  const toggleInList = (setter) => (id) =>
    setter((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );

  let body;
  if (!configured) {
    body = <SetupScreen missing={missing} />;
  } else if (status === "loading") {
    body = <LoadingScreen label="Checking your session…" />;
  } else if (status === "unauthenticated" || session?.error) {
    body = <SignInScreen error={Boolean(session?.error)} />;
  } else if (chats === null && !chatsError) {
    body = <LoadingScreen label="Turning your inbox into chats…" />;
  } else if (chatsError === "session") {
    body = <SignInScreen error />;
  } else if (chatsError) {
    body = (
      <main className="screen">
        <div className="screen-card" role="alert">
          <h1>MailChat</h1>
          <p className="screen-body">{chatsError}</p>
          <button
            className="primary-button"
            onClick={() => refreshNow({ manual: true })}
          >
            Retry
          </button>
        </div>
      </main>
    );
  } else {
    body = (
      <div
        className={`app-shell ${mobileChatOpen ? "app-shell-chat-open" : ""}`}
      >
        <ChatList
          view={view}
          onViewChange={(next) => {
            setView(next);
            setMobileChatOpen(false);
          }}
          category={category}
          onCategoryChange={setCategory}
          categoryDots={categoryDots}
          search={search}
          onSearchChange={setSearch}
          chats={visibleChats}
          selectedId={selectedId}
          onSelect={handleSelect}
          pinned={pinned}
          muted={muted}
          onTogglePin={toggleInList(setPinned)}
          onToggleMute={toggleInList(setMuted)}
          onMarkRead={handleMarkRead}
          onMarkUnread={handleMarkUnread}
          onArchive={handleArchive}
          onUnarchive={handleUnarchive}
          onStar={handleStar}
          onUnstar={handleUnstar}
          onDeleteChat={setDeleteTarget}
          onRestoreChat={handleRestoreChat}
          listState={
            view === "trash"
              ? trashLoading && trashChats === null
                ? "loading"
                : trashError && trashChats === null
                  ? "error"
                  : null
              : null
          }
          onRetryList={() => loadTrash()}
          user={session?.user}
          onSignOut={() => signOut()}
          theme={theme}
          onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
          onCompose={() =>
            setComposeInitial({
              title: "New chat",
              to: [],
              cc: [],
              subject: "",
              body: "",
            })
          }
          onRefresh={() => refreshNow({ manual: true })}
          refreshing={refreshing}
          hasMore={
            view === "trash" ? Boolean(trashNextCursor) : Boolean(nextCursor)
          }
          loadingOlder={loadingOlder}
          onLoadOlder={loadOlder}
          hasArchived={(effectiveChats || []).some((chat) => chat.archived)}
          anyUnread={categoryDots.All}
        />
        <Conversation
          chat={selectedChat}
          messages={detail.messages}
          optimisticMessages={optimisticMessages.filter(
            (m) => m.chatId === selectedId,
          )}
          loading={detail.loading}
          error={detail.error}
          onRetry={() => selectedChat && loadDetail(selectedChat)}
          onBack={() => setMobileChatOpen(false)}
          onMessagesSeen={handleMessagesSeen}
          selfEmail={accountEmail}
          onSend={handleSendInChat}
          onRetrySend={handleRetrySend}
          onDeleteDraft={handleDeleteDraft}
          onForward={handleForward}
          onArchive={handleArchive}
          onUnarchive={handleUnarchive}
          onStar={handleStar}
          onUnstar={handleUnstar}
          onMarkUnread={handleMarkUnread}
          onDeleteChat={setDeleteTarget}
          inTrash={selectedInTrash}
          onRestoreChat={handleRestoreChat}
          showToast={showToast}
        />
        {toast ? (
          <div className="toast" role="status">
            <span className="toast-icon" aria-hidden="true">
              <Icon
                name={
                  /couldn|fail|error|too (large|many)|aren't/i.test(
                    toast.message,
                  )
                    ? "alert"
                    : "check"
                }
                size={15}
                strokeWidth={2.4}
              />
            </span>
            <span>{toast.message}</span>
            {toast.actionLabel ? (
              <button
                className="toast-action"
                onClick={() => {
                  setToast(null);
                  toast.onAction?.();
                }}
              >
                {toast.actionLabel}
              </button>
            ) : null}
          </div>
        ) : null}
        {composeInitial ? (
          <ComposeModal
            initial={composeInitial}
            onClose={() => setComposeInitial(null)}
            onSend={handleComposeSend}
          />
        ) : null}
        {deleteTarget ? (
          <div
            className="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Delete chat"
          >
            <div className="modal-card">
              <h3>Delete this chat?</h3>
              <p className="modal-body">
                This moves{" "}
                <strong>
                  {deleteTarget.messageCount} mail
                  {deleteTarget.messageCount === 1 ? "" : "s"}
                </strong>{" "}
                with {deleteTarget.title} to Gmail Trash, where they stay
                recoverable for 30 days. Nothing is permanently deleted.
              </p>
              <p className="modal-body">
                Just want it out of your inbox? Archive keeps the mail and hides
                the chat.
              </p>
              <footer className="modal-footer">
                <button
                  className="secondary-button"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </button>
                <button
                  className="secondary-button"
                  onClick={() => {
                    const chat = deleteTarget;
                    setDeleteTarget(null);
                    handleArchive(chat);
                  }}
                >
                  Archive instead
                </button>
                <button
                  className="danger-button"
                  onClick={() => handleDeleteConfirmed(deleteTarget)}
                >
                  Move to Trash
                </button>
              </footer>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>MailChat — your Gmail, as chats</title>
        <meta
          name="description"
          content="MailChat turns your Gmail inbox into WhatsApp-style chats: one person, one chat."
        />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <meta name="theme-color" content="#FA2B4E" />
        <meta property="og:title" content="MailChat — your Gmail, as chats" />
        <meta
          property="og:description"
          content="MailChat turns your Gmail inbox into WhatsApp-style chats: one person, one chat."
        />
        <meta property="og:type" content="website" />
      </Head>
      {body}
    </>
  );
}

export async function getServerSideProps({ req, res }) {
  // Imported lazily so the page still builds/renders with no env vars set.
  const { isConfigured, missingEnv, authOptions } = await import("@/lib/auth");
  const configured = isConfigured();
  let session = null;
  if (configured) {
    const { getServerSession } = await import("next-auth/next");
    session = await getServerSession(req, res, authOptions);
  }
  return {
    props: {
      configured,
      missing: missingEnv(),
      session,
    },
  };
}
