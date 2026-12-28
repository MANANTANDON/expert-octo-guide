export default function Avatar({ initials, colour, size = 44, image = null, title = "" }) {
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        className="avatar avatar-image"
        src={image}
        alt={title}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: colour || "#fa2b4e",
        fontSize: Math.round(size * 0.36),
      }}
    >
      {initials || "?"}
    </span>
  );
}
