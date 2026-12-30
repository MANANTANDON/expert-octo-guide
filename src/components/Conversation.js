import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";
import MessageBubble from "@/components/MessageBubble";
import { LogoMark } from "@/components/Screens";
import { AttachmentChips, filesToAttachments } from "@/components/attachments";
import { extractLinks, formatBytes } from "@/lib/parse";
import { formatDateSeparator, sameDay } from "@/lib/format";
import { replyRecipients, replySubject } from "@/lib/mime";

export function EmptyPane() {
  return (
    <main className="conversation-pane conversation-empty">
      <div className="empty-state">
        <LogoMark size={84} />
        <h2>MailChat</h2>
        <p>Select a chat to read your mail as a conversation.</p>
      </div>
      <p className="empty-privacy">
        <Icon name="lock" size={13} /> Your mail stays in your Gmail — MailChat
        is just the chat layer.
      </p>
    </main>
  );
}

function InfoPanel({ chat, messages, onClose }) {
  const files = useMemo(
    () =>
      (messages || []).flatMap((message) =>
        (message.attachments || []).map((attachment) => ({
          ...attachment,
          messageId: message.id,
        })),
      ),
    [messages],
  );
  const links = useMemo(
    () => extractLinks((messages || []).map((m) => m.text || "").join("\n")),
    [messages],
  );
  const topics = useMemo(
    () => [...new Set((messages || []).map((m) => m.subject).filter(Boolean))],
    [messages],
  );

  return (
    <aside className="info-panel" aria-label="Chat info">
      <header className="info-header">
        <button
          className="icon-button info-close"
          onClick={onClose}
          aria-label="Close info"
        >
          <span className="info-close-x">
            <Icon name="x" size={17} />
          </span>
          <span className="info-close-chevron">
            <Icon name="back" size={20} strokeWidth={2.7} />
          </span>
        </button>
        <h3>{chat.isGroup ? "Group info" : "Chat info"}</h3>
      </header>
      <div className="info-body">
        <div className="info-hero">
          <Avatar
            initials={chat.avatar.initials}
            colour={chat.avatar.colour}
            size={80}
          />
          <h4>{chat.title}</h4>
          <p>
            {chat.isGroup
              ? `${chat.participants.length + 1} participants`
              : chat.participants[0]?.email}
          </p>
          <span className="category-badge">{chat.category}</span>
        </div>

        <section>
          <h5>Participants</h5>
          <ul className="info-list">
            {chat.participants.map((person) => (
              <li key={person.email}>
                <span>{person.name || person.email}</span>
                {person.name ? <small>{person.email}</small> : null}
              </li>
            ))}
            <li>
              <span>You</span>
            </li>
          </ul>
        </section>

        {topics.length ? (
          <section>
            <h5>Topics in this chat</h5>
            <ul className="info-list">
              {topics.slice(0, 12).map((topic) => (
                <li key={topic}>
                  <span>{topic}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {files.length ? (
          <section>
            <h5>Files</h5>
            <ul className="info-list">
              {files.map((file) => (
                <li key={`${file.messageId}-${file.attachmentId}`}>
                  <a
                    href={`/api/attachment?messageId=${encodeURIComponent(file.messageId)}&attachmentId=${encodeURIComponent(file.attachmentId)}&filename=${encodeURIComponent(file.filename)}&mime=${encodeURIComponent(file.mimeType)}`}
                    download={file.filename}
                  >
                    <Icon name="attach" size={13} /> {file.filename}
                  </a>
                  <small>{formatBytes(file.size)}</small>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {links.length ? (
          <section>
            <h5>Links</h5>
            <ul className="info-list info-links">
              {links.map((link) => (
                <li key={link}>
                  <a href={link} target="_blank" rel="noreferrer noopener">
                    {link}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="info-note">
          {chat.messageCount} mail{chat.messageCount === 1 ? "" : "s"} loaded in
          this chat. Read state, archive, star and delete sync to Gmail; pin and
          mute stay on this device.
        </p>
      </div>
    </aside>
  );
}

export default function Conversation({
  chat,
  messages,
  optimisticMessages,
  loading,
  error,
  onRetry,
  onBack,
  onMessagesSeen,
  selfEmail,
  onSend,
  onRetrySend,
  onDeleteDraft,
  onForward,
  onArchive,
  onUnarchive,
  onStar,
  onUnstar,
  onMarkUnread,
  onDeleteChat,
  inTrash = false,
  onRestoreChat,
  showToast,
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingNew, setPendingNew] = useState([]);
  // Drafts are per chat and live here, so auto-refresh polling can never
  // clobber in-progress typing.
  const [drafts, setDrafts] = useState({});
  const [subjectEdits, setSubjectEdits] = useState({});
  const [subjectOpenFor, setSubjectOpenFor] = useState(null);
  const [attachmentsByChat, setAttachmentsByChat] = useState({});
  const scrollRef = useRef(null);
  const composerRef = useRef(null);
  const fileRef = useRef(null);
  const nearBottomRef = useRef(true);
  const seenIdsRef = useRef(new Set());
  const chatIdRef = useRef(null);

  useEffect(() => {
    setInfoOpen(false);
    setMenuOpen(false);
    setPendingNew([]);
    nearBottomRef.current = true;
    seenIdsRef.current = new Set();
    chatIdRef.current = chat?.id || null;
  }, [chat?.id]);

  const allMessages = useMemo(() => {
    const server = messages || [];
    const serverIds = new Set(server.map((m) => m.id));
    // A poll can surface Gmail's copy of a just-sent mail before the send
    // response returns; hide the optimistic twin if an identical sent
    // mail is already here (failed drafts always stay visible).
    const serverSentKeys = new Set(
      server
        .filter((m) => m.fromSelf)
        .map((m) => `${m.subject}|${(m.text || "").trim()}`),
    );
    const pending = (optimisticMessages || []).filter((m) => {
      if (m.serverId && serverIds.has(m.serverId)) return false;
      if (
        m.status !== "failed" &&
        serverSentKeys.has(`${m.subject}|${(m.text || "").trim()}`)
      ) {
        return false;
      }
      return true;
    });
    return [...server, ...pending].sort(
      (a, b) => a.internalDate - b.internalDate,
    );
  }, [messages, optimisticMessages]);

  const scrollToBottom = (behavior = "auto") => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
    nearBottomRef.current = true;
  };

  // New messages (initial load, auto-refresh append, own optimistic send):
  // follow down if near the bottom, else offer a jump pill. Only incoming
  // mail counts as "seen" for read-state sync.
  useEffect(() => {
    if (!allMessages.length || chatIdRef.current !== chat?.id) return;
    const fresh = allMessages.filter((m) => !seenIdsRef.current.has(m.id));
    if (!fresh.length) return;
    const isInitial = seenIdsRef.current.size === 0;
    for (const message of fresh) seenIdsRef.current.add(message.id);
    const freshIncoming = fresh.filter((m) => !m.fromSelf).map((m) => m.id);
    const ownSend = fresh.some((m) => m.optimistic);
    if (isInitial || nearBottomRef.current || ownSend) {
      scrollToBottom(isInitial ? "auto" : "smooth");
      setPendingNew([]);
      if (freshIncoming.length) onMessagesSeen?.(freshIncoming);
    } else {
      setPendingNew((current) => [...current, ...freshIncoming]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allMessages, chat?.id]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottomRef.current && pendingNew.length) {
      onMessagesSeen?.(pendingNew);
      setPendingNew([]);
    }
  };

  const jumpToNew = () => {
    scrollToBottom("smooth");
    if (pendingNew.length) onMessagesSeen?.(pendingNew);
    setPendingNew([]);
  };

  if (!chat) return <EmptyPane />;

  const subtitle = chat.isGroup
    ? chat.participants.map((p) => p.name || p.email).join(", ")
    : chat.isSelfChat
      ? "Mail yourself"
      : "";

  const messageList = messages || [];
  const latestMessage = messageList[messageList.length - 1] || null;
  const defaultSubject = replySubject(
    latestMessage?.subject || chat.lastMessage?.subject || "",
  );
  const subject = subjectEdits[chat.id] ?? defaultSubject;
  const isNewTopic = subject.trim() !== defaultSubject;
  const draft = drafts[chat.id] || "";
  const attachments = attachmentsByChat[chat.id] || [];
  const canSend = Boolean(draft.trim() || attachments.length);

  const setDraft = (value) =>
    setDrafts((current) => ({ ...current, [chat.id]: value }));
  const setAttachments = (next) =>
    setAttachmentsByChat((current) => ({ ...current, [chat.id]: next }));

  const autoGrow = () => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  };

  const handleSend = () => {
    if (!canSend) return;
    const { to, cc } = replyRecipients(chat, latestMessage, selfEmail);
    onSend({
      chat,
      to,
      cc,
      subject: subject.trim() || defaultSubject,
      text: draft,
      attachments,
      // Thread only when replying on the same topic; a new topic starts
      // a fresh thread with the same people.
      threadId: isNewTopic ? null : latestMessage?.threadId || null,
      inReplyTo: isNewTopic ? "" : latestMessage?.rfcMessageId || "",
      references: isNewTopic ? "" : latestMessage?.references || "",
    });
    setDraft("");
    setAttachments([]);
    setSubjectEdits((current) => {
      const next = { ...current };
      delete next[chat.id];
      return next;
    });
    setSubjectOpenFor(null);
    requestAnimationFrame(autoGrow);
  };

  const handleFiles = async (event) => {
    const result = await filesToAttachments(event.target.files, attachments);
    setAttachments(result.attachments);
    if (result.error) showToast?.(result.error);
    else if (result.warning) showToast?.(result.warning);
    event.target.value = "";
  };

  const menuAction = (fn) => () => {
    setMenuOpen(false);
    fn(chat);
  };

  let previousSubject = null;
  let previousDate = null;

  return (
    <>
      <main className="conversation-pane">
        <header className="conversation-header">
          <div className="conversation-header-side">
            <button
              className="icon-button back-button"
              onClick={onBack}
              aria-label="Back to chats"
            >
              <Icon name="back" size={20} strokeWidth={2.7} />
            </button>
          </div>
          <button
            className="conversation-title"
            onClick={() => setInfoOpen(true)}
          >
            <span className="conversation-avatar-ring">
              <Avatar
                initials={chat.avatar.initials}
                colour={chat.avatar.colour}
                size={62}
              />
            </span>
            <span className="conversation-name-pill">
              {chat.title}
              <span className="conversation-name-chevron" aria-hidden="true">
                ›
              </span>
            </span>
            {subtitle ? (
              <span className="conversation-subtitle">{subtitle}</span>
            ) : null}
          </button>
          <div className="conversation-header-side" />
        </header>

        {inTrash ? (
          <div className="trash-banner" role="note">
            <span>
              This chat is in Trash. Gmail deletes it automatically after 30
              days.
            </span>
            <button
              className="trash-restore-button"
              onClick={() => onRestoreChat?.(chat)}
            >
              <Icon name="restore" size={14} /> Restore
            </button>
          </div>
        ) : null}

        <div className="messages" ref={scrollRef} onScroll={handleScroll}>
          {loading ? (
            <div className="messages-state" aria-busy="true">
              <div className="spinner" />
              <p>Loading mails…</p>
            </div>
          ) : error ? (
            <div className="messages-state" role="alert">
              <p>{error}</p>
              <button className="primary-button" onClick={onRetry}>
                Retry
              </button>
            </div>
          ) : (
            allMessages.map((message) => {
              const showDate =
                !previousDate || !sameDay(previousDate, message.internalDate);
              const showTopic = message.subject !== previousSubject;
              previousDate = message.internalDate;
              previousSubject = message.subject;
              return (
                <Fragment key={message.id}>
                  {showDate ? (
                    <div className="date-separator">
                      <span>{formatDateSeparator(message.internalDate)}</span>
                    </div>
                  ) : null}
                  <MessageBubble
                    message={message}
                    isGroup={chat.isGroup}
                    showTopic={showTopic}
                    onForward={onForward}
                    onRetrySend={onRetrySend}
                    onDeleteDraft={onDeleteDraft}
                  />
                </Fragment>
              );
            })
          )}
        </div>

        {pendingNew.length ? (
          <button className="new-messages-pill" onClick={jumpToNew}>
            ↓ {pendingNew.length} new message
            {pendingNew.length === 1 ? "" : "s"}
          </button>
        ) : null}

        {inTrash ? (
          <div className="composer-wrap composer-wrap-trash">
            <p className="trash-composer-note">
              You can’t reply to a trashed chat. Restore it to continue the
              conversation.
            </p>
          </div>
        ) : (
          <div className="composer-wrap">
            {subjectOpenFor === chat.id ? (
              <div className="composer-subject">
                <span>Topic</span>
                <input
                  type="text"
                  value={subject}
                  aria-label="Subject / topic"
                  placeholder="Subject"
                  autoFocus
                  onChange={(event) =>
                    setSubjectEdits((current) => ({
                      ...current,
                      [chat.id]: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      composerRef.current?.focus();
                    }
                  }}
                />
                {isNewTopic ? (
                  <span className="composer-subject-note">new topic</span>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="composer-topic"
                onClick={() => setSubjectOpenFor(chat.id)}
                title="Change topic / subject"
              >
                Topic: {subject} <Icon name="edit" size={11} />
              </button>
            )}
            <footer className="composer" aria-label="Composer">
              <AttachmentChips
                attachments={attachments}
                onRemove={(index) =>
                  setAttachments(attachments.filter((_, i) => i !== index))
                }
              />
              <div className="composer-row">
                <button
                  type="button"
                  className="composer-icon-button"
                  aria-label="Attach files"
                  title="Attach files"
                  onClick={() => fileRef.current?.click()}
                >
                  <Icon name="plus" size={21} />
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  hidden
                  onChange={handleFiles}
                />
                <textarea
                  ref={composerRef}
                  className="composer-input"
                  rows={1}
                  value={draft}
                  placeholder={`Message ${chat.title}`}
                  aria-label="Message"
                  onChange={(event) => {
                    setDraft(event.target.value);
                    autoGrow();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      handleSend();
                    }
                  }}
                />
                <button
                  type="button"
                  className="composer-send"
                  aria-label="Send"
                  title="Send"
                  disabled={!canSend}
                  onClick={handleSend}
                >
                  <Icon name="arrowUp" size={18} strokeWidth={2.2} />
                </button>
              </div>
            </footer>
          </div>
        )}
      </main>
      {infoOpen ? (
        <InfoPanel
          chat={chat}
          messages={messages}
          onClose={() => setInfoOpen(false)}
        />
      ) : null}
    </>
  );
}
