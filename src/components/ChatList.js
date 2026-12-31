import { useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";
import { CATEGORIES } from "@/lib/classify";
import { formatChatTime } from "@/lib/format";

const CHIP_CATEGORIES = ["All", ...CATEGORIES];

function NavItem({ icon, label, active, onClick, dot }) {
  return (
    <button
      className={`nav-item ${active ? "nav-item-active" : ""}`}
      onClick={onClick}
      title={label}
      aria-label={label}
    >
      <span className="nav-icon" aria-hidden="true">
        {icon}
        {dot ? <span className="nav-dot" /> : null}
      </span>
      <span className="nav-label">{label}</span>
    </button>
  );
}

export default function ChatList({
  view,
  onViewChange,
  category,
  onCategoryChange,
  categoryDots,
  search,
  onSearchChange,
  chats,
  selectedId,
  onSelect,
  pinned,
  muted,
  onTogglePin,
  onToggleMute,
  onMarkRead,
  onMarkUnread,
  onArchive,
  onUnarchive,
  onStar,
  onUnstar,
  onDeleteChat,
  onRestoreChat,
  listState,
  onRetryList,
  user,
  onSignOut,
  theme,
  onToggleTheme,
  onCompose,
  onRefresh,
  refreshing,
  hasArchived,
  anyUnread,
  hasMore,
  loadingOlder,
  onLoadOlder,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [navExpanded, setNavExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    try {
      setNavExpanded(
        window.localStorage.getItem("mailchat-nav-expanded") === "1",
      );
    } catch {}
  }, []);

  const toggleNav = () => {
    setNavExpanded((open) => {
      try {
        window.localStorage.setItem("mailchat-nav-expanded", open ? "0" : "1");
      } catch {}
      return !open;
    });
  };
  const [rowMenuId, setRowMenuId] = useState(null);
  const chipsRef = useRef(null);

  // Keep the active chip fully in view inside the carousel.
  useEffect(() => {
    const el = chipsRef.current?.querySelector(".chip-active");
    el?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [category]);

  // Mouse-wheel over the chip row scrolls it sideways.
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return undefined;
    const onWheel = (event) => {
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        el.scrollLeft += event.deltaY;
        event.preventDefault();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <>
      <aside
        className={`sidebar ${navExpanded ? "sidebar-expanded" : ""}`}
        aria-label="MailChat navigation"
      >
        <div className="sidebar-nav">
          <button
            className="nav-item nav-toggle"
            onClick={toggleNav}
            title={navExpanded ? "Collapse sidebar" : "Expand sidebar"}
            aria-label={navExpanded ? "Collapse sidebar" : "Expand sidebar"}
            aria-expanded={navExpanded}
          >
            <span className="nav-toggle-mark" aria-hidden="true">
              <span className="nav-logo">
                <Icon name="chats" size={17} strokeWidth={2} />
              </span>
              <span className="nav-toggle-icon">
                <Icon name="panel" />
              </span>
            </span>
            <span className="nav-wordmark">MailChat</span>
          </button>
          <NavItem
            icon={<Icon name="chats" />}
            label="Chats"
            active={view === "chats"}
            dot={anyUnread}
            onClick={() => onViewChange("chats")}
          />
          <NavItem
            icon={<Icon name="star" />}
            label="Starred"
            active={view === "starred"}
            onClick={() => onViewChange("starred")}
          />
          <NavItem
            icon={<Icon name="archive" />}
            label="Archived"
            active={view === "archived"}
            onClick={() => onViewChange("archived")}
          />
          <NavItem
            icon={<Icon name="trash" />}
            label="Trash"
            active={view === "trash"}
            onClick={() => onViewChange("trash")}
          />
          <NavItem
            icon={<Icon name={theme === "dark" ? "sun" : "moon"} />}
            label={theme === "dark" ? "Light theme" : "Dark theme"}
            active={false}
            onClick={onToggleTheme}
          />
        </div>
        <div className="sidebar-profile">
          <Avatar
            initials={(user?.name || user?.email || "Y")
              .slice(0, 1)
              .toUpperCase()}
            colour="#fa2b4e"
            size={32}
            image={user?.image}
            title={user?.name || ""}
          />
          <div className="sidebar-profile-text">
            <span className="sidebar-profile-name">{user?.name || "You"}</span>
            <span className="sidebar-profile-email">{user?.email}</span>
          </div>
          <button
            className="icon-button"
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
          >
            <Icon name="signOut" size={17} />
          </button>
        </div>
      </aside>

      <section className="chat-list-pane" aria-label="Chat list">
        {settingsOpen ? (
          <div className="settings-page">
            <header className="settings-header">
              <span className="settings-header-spacer" />
              <h1 className="chat-list-title">Settings</h1>
              <span className="settings-header-spacer" />
            </header>

            <div className="settings-body">
              <div className="settings-card settings-profile-card">
                <Avatar
                  initials={(user?.name || user?.email || "Y")
                    .slice(0, 1)
                    .toUpperCase()}
                  colour="#fa2b4e"
                  size={62}
                  image={user?.image}
                />
                <div className="settings-profile-text">
                  <span className="settings-profile-name">
                    {user?.name || "You"}
                  </span>
                  <span className="settings-profile-email">{user?.email}</span>
                </div>
              </div>

              <p className="settings-section-label">Appearance</p>
              <div className="settings-card">
                <button className="settings-row" onClick={onToggleTheme}>
                  <span className="settings-row-icon">
                    <Icon name={theme === "dark" ? "moon" : "sun"} size={19} />
                  </span>
                  <span className="settings-row-text">
                    <span>Dark theme</span>
                    <span className="settings-row-sub">
                      {theme === "dark" ? "On" : "Off"}
                    </span>
                  </span>
                  <span
                    className={`settings-switch ${theme === "dark" ? "settings-switch-on" : ""}`}
                    aria-hidden="true"
                  >
                    <span className="settings-switch-knob" />
                  </span>
                </button>
              </div>

              <p className="settings-section-label">Account</p>
              <div className="settings-card">
                <button
                  className="settings-row settings-row-danger"
                  onClick={onSignOut}
                >
                  <span className="settings-row-icon">
                    <Icon name="signOut" size={19} />
                  </span>
                  <span className="settings-row-text">
                    <span>Sign out</span>
                  </span>
                </button>
              </div>

              <div className="settings-about">
                <span className="nav-logo settings-about-logo">
                  <Icon name="chats" size={17} strokeWidth={2} />
                </span>
                <span>MailChat</span>
                <span className="settings-about-sub">Your Gmail, as chats</span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <header className="chat-list-header">
              <button
                className={`icon-button icon-button-circle refresh-button${refreshing ? " spinning" : ""}`}
                aria-label="Refresh mail"
                title="Refresh mail"
                onClick={onRefresh}
              >
                <span className="refresh-icon">
                  <Icon name="refresh" size={17} strokeWidth={1.8} />
                </span>
                <span className="header-dots" aria-hidden="true">
                  •••
                </span>
              </button>
              <h1 className="chat-list-title">
                {view === "archived"
                  ? "Archived"
                  : view === "starred"
                    ? "Starred"
                    : view === "trash"
                      ? "Trash"
                      : "Chats"}
              </h1>
              <button
                className="compose-button"
                aria-label="New chat"
                title="New chat"
                onClick={onCompose}
              >
                <Icon name="plus" size={20} strokeWidth={2} />
              </button>
            </header>

            <div className="search-wrap">
              <span className="search-icon" aria-hidden="true">
                <Icon name="search" size={16} />
              </span>
              <input
                className="search-input"
                type="search"
                placeholder="Search"
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                aria-label="Search chats"
              />
            </div>

            {view === "chats" ? (
              <div
                className="chips-carousel"
                ref={chipsRef}
                role="tablist"
                aria-label="Categories"
              >
                {CHIP_CATEGORIES.map((name) => (
                  <button
                    key={name}
                    role="tab"
                    aria-selected={category === name}
                    className={`chip ${category === name ? "chip-active" : ""}`}
                    onClick={() => onCategoryChange(name)}
                  >
                    {name}
                    {categoryDots[name] ? (
                      <span className="chip-dot" aria-label="has unread mail" />
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}

            {view === "trash" ? (
              <p className="trash-note">
                Trashed mail is deleted by Gmail automatically after 30 days.
                Restore a chat to move it back.
              </p>
            ) : null}

            <div
              className="chat-rows"
              role="list"
              onScroll={(event) => {
                const el = event.currentTarget;
                if (
                  hasMore &&
                  !loadingOlder &&
                  el.scrollHeight - el.scrollTop - el.clientHeight < 420
                ) {
                  onLoadOlder?.();
                }
              }}
            >
              {view === "chats" && hasArchived && !search ? (
                <button
                  className="archived-row"
                  onClick={() => onViewChange("archived")}
                >
                  <span className="archived-icon" aria-hidden="true">
                    <Icon name="archive" />
                  </span>
                  <span>Archived</span>
                </button>
              ) : null}

              {listState === "loading" ? (
                <div className="empty-list" aria-busy="true">
                  <div className="spinner spinner-small" />
                  <p>Loading trash…</p>
                </div>
              ) : listState === "error" ? (
                <div className="empty-list" role="alert">
                  <p>Couldn’t load your trash from Gmail.</p>
                  <button className="text-button" onClick={onRetryList}>
                    Retry
                  </button>
                </div>
              ) : chats.length === 0 ? (
                <p className="empty-list">
                  {search
                    ? `No chats match “${search}”.`
                    : view === "archived"
                      ? "No archived chats in the loaded mail."
                      : view === "starred"
                        ? "No starred chats in the loaded mail."
                        : view === "trash"
                          ? "Trash is empty."
                          : "No chats here yet."}
                </p>
              ) : (
                chats.map((chat) => {
                  const isPinned = pinned.includes(chat.id);
                  const isMuted = muted.includes(chat.id);
                  return (
                    <div
                      key={chat.id}
                      role="listitem"
                      className={`chat-row ${selectedId === chat.id ? "chat-row-selected" : ""}`}
                    >
                      <button
                        className="chat-row-main"
                        onClick={() => onSelect(chat)}
                      >
                        <Avatar
                          initials={chat.avatar.initials}
                          colour={chat.avatar.colour}
                          size={44}
                          title={chat.title}
                        />
                        <span className="chat-row-text">
                          <span className="chat-row-top">
                            <span
                              className={`chat-row-name ${chat.unreadCount > 0 ? "chat-row-name-unread" : ""}`}
                            >
                              {chat.title}
                            </span>
                            <span
                              className={`chat-row-time ${chat.unreadCount > 0 ? "chat-row-time-unread" : ""}`}
                            >
                              {formatChatTime(chat.lastActivity)}
                            </span>
                          </span>
                          <span className="chat-row-bottom">
                            <span className="chat-row-preview">
                              {chat.lastMessage.fromSelf ? (
                                <span className="tick" aria-hidden="true">
                                  ✓{" "}
                                </span>
                              ) : chat.isGroup ? (
                                <span className="preview-sender">
                                  {chat.lastMessage.fromName}:{" "}
                                </span>
                              ) : null}
                              {chat.lastMessage.snippet ||
                                chat.lastMessage.subject ||
                                "(no preview)"}
                            </span>
                            <span className="chat-row-icons">
                              {isMuted ? (
                                <span
                                  className="row-flag"
                                  title="Muted (this device)"
                                >
                                  <Icon name="mute" size={14} />
                                </span>
                              ) : null}
                              {isPinned ? (
                                <span
                                  className="row-flag"
                                  title="Pinned (this device)"
                                >
                                  <Icon name="pin" size={14} />
                                </span>
                              ) : null}
                              {chat.unreadCount > 0 ? (
                                <span className="unread-badge">
                                  {chat.unreadCount}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </span>
                      </button>
                      <div className="menu-wrap row-menu-wrap">
                        <button
                          className="row-menu-button"
                          aria-label={`Options for ${chat.title}`}
                          onClick={() =>
                            setRowMenuId(rowMenuId === chat.id ? null : chat.id)
                          }
                        >
                          <Icon name="chevronDown" size={16} />
                        </button>
                        {rowMenuId === chat.id ? (
                          view === "trash" ? (
                            <div className="dropdown dropdown-row" role="menu">
                              <button
                                onClick={() => {
                                  onRestoreChat(chat);
                                  setRowMenuId(null);
                                }}
                              >
                                Restore chat
                              </button>
                              <p className="dropdown-note">
                                Restoring moves this chat’s mail out of Trash.
                                Gmail deletes trash automatically after 30 days.
                              </p>
                            </div>
                          ) : (
                            <div className="dropdown dropdown-row" role="menu">
                              <button
                                onClick={() => {
                                  onTogglePin(chat.id);
                                  setRowMenuId(null);
                                }}
                              >
                                {isPinned ? "Unpin chat" : "Pin chat"}
                              </button>
                              <button
                                onClick={() => {
                                  onToggleMute(chat.id);
                                  setRowMenuId(null);
                                }}
                              >
                                {isMuted ? "Unmute chat" : "Mute chat"}
                              </button>
                              {chat.unreadCount > 0 ? (
                                <button
                                  onClick={() => {
                                    onMarkRead(chat);
                                    setRowMenuId(null);
                                  }}
                                >
                                  Mark as read
                                </button>
                              ) : (
                                <button
                                  onClick={() => {
                                    onMarkUnread(chat);
                                    setRowMenuId(null);
                                  }}
                                >
                                  Mark as unread
                                </button>
                              )}
                              {chat.starred ? (
                                <button
                                  onClick={() => {
                                    onUnstar(chat);
                                    setRowMenuId(null);
                                  }}
                                >
                                  Unstar chat
                                </button>
                              ) : (
                                <button
                                  onClick={() => {
                                    onStar(chat);
                                    setRowMenuId(null);
                                  }}
                                >
                                  Star chat
                                </button>
                              )}
                              {chat.archived ? (
                                <button
                                  onClick={() => {
                                    onUnarchive(chat);
                                    setRowMenuId(null);
                                  }}
                                >
                                  Unarchive chat
                                </button>
                              ) : (
                                <button
                                  onClick={() => {
                                    onArchive(chat);
                                    setRowMenuId(null);
                                  }}
                                >
                                  Archive chat
                                </button>
                              )}
                              <button
                                className="dropdown-danger"
                                onClick={() => {
                                  onDeleteChat(chat);
                                  setRowMenuId(null);
                                }}
                              >
                                Delete chat
                              </button>
                              <p className="dropdown-note">
                                Pin &amp; mute are saved on this device only.
                              </p>
                            </div>
                          )
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
              {chats.length > 0 ? (
                <div className="chat-rows-footer" aria-live="polite">
                  {loadingOlder ? (
                    <>
                      <div className="spinner spinner-small" />
                      <span>Loading older mail…</span>
                    </>
                  ) : hasMore ? (
                    <button className="text-button" onClick={onLoadOlder}>
                      Load older chats
                    </button>
                  ) : (
                    <span>You’re all caught up — that’s every mail.</span>
                  )}
                </div>
              ) : null}
            </div>
          </>
        )}
        <nav className="mobile-nav" aria-label="MailChat navigation">
          <button
            className={settingsOpen ? "mobile-nav-active" : ""}
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
          >
            <Icon name="settings" size={23} />
            <span>Settings</span>
          </button>
          <button
            className={
              !settingsOpen && view === "chats" ? "mobile-nav-active" : ""
            }
            onClick={() => {
              setSettingsOpen(false);
              onViewChange("chats");
            }}
            aria-label="Chats"
          >
            <Icon name="chats" size={23} />
            <span>Chats</span>
            {anyUnread ? <span className="mobile-nav-dot" /> : null}
          </button>
          <button
            className={
              !settingsOpen && view === "starred" ? "mobile-nav-active" : ""
            }
            onClick={() => {
              setSettingsOpen(false);
              onViewChange("starred");
            }}
            aria-label="Starred"
          >
            <Icon name="star" size={23} />
            <span>Starred</span>
          </button>
          <button
            className={
              !settingsOpen && view === "archived" ? "mobile-nav-active" : ""
            }
            onClick={() => {
              setSettingsOpen(false);
              onViewChange("archived");
            }}
            aria-label="Archived"
          >
            <Icon name="archive" size={23} />
            <span>Archived</span>
          </button>
          <button
            className={
              !settingsOpen && view === "trash" ? "mobile-nav-active" : ""
            }
            onClick={() => {
              setSettingsOpen(false);
              onViewChange("trash");
            }}
            aria-label="Trash"
          >
            <Icon name="trash" size={23} />
            <span>Trash</span>
          </button>
        </nav>
      </section>
    </>
  );
}
