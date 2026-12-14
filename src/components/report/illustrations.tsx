export function Mark() {
  return (
    <svg
      viewBox="0 0 40 40"
      width="36"
      height="36"
      fill="currentColor"
      aria-hidden
    >
      <path d="M20.3 1c.8 11.7 4.7 16.3 16.9 18.2C25 21 21 25.4 19.7 39 18.6 25.8 14.9 21.4 2.8 20 15 17.8 19.3 12.8 20.3 1Z" />
      <ellipse
        cx="20"
        cy="20"
        rx="21.5"
        ry="6.4"
        transform="rotate(-40 20 20)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
      />
    </svg>
  )
}

export function Sky() {
  return (
    <div className="sky" aria-hidden>
      <img
        className="sunrise"
        src="/dawn.webp"
        width="2172"
        height="724"
        alt=""
        fetchPriority="high"
        draggable={false}
      />
      <i className="star-field" />
    </div>
  )
}
