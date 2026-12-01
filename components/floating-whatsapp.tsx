"use client";

import { useEffect, useState } from "react";

const whatsappNumber = process.env.NEXT_PUBLIC_WHATSAPP_BUSINESS_NUMBER?.replace(/\D/g, "");

export function FloatingWhatsApp() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (window.scrollY > 0) {
      setVisible(true);
      return;
    }

    const revealOnFirstScroll = () => {
      if (window.scrollY <= 0) return;
      setVisible(true);
      window.removeEventListener("scroll", revealOnFirstScroll);
    };

    window.addEventListener("scroll", revealOnFirstScroll, { passive: true });
    return () => window.removeEventListener("scroll", revealOnFirstScroll);
  }, []);

  if (!visible || !whatsappNumber) return null;

  return (
    <a
      className="floating-whatsapp"
      href={`https://wa.me/${whatsappNumber}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Contactar por WhatsApp"
      title="Contactar por WhatsApp"
    >
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M16.04 3.2A12.72 12.72 0 0 0 5.1 22.4L3.3 28.9l6.67-1.75A12.72 12.72 0 1 0 16.04 3.2Zm0 23.1c-1.9 0-3.77-.5-5.4-1.46l-.39-.23-3.96 1.04 1.06-3.86-.25-.4a10.53 10.53 0 1 1 8.94 4.91Zm5.78-7.9c-.32-.16-1.9-.94-2.2-1.05-.3-.11-.51-.16-.73.16-.21.32-.83 1.05-1.02 1.27-.19.21-.38.24-.7.08-.32-.16-1.35-.5-2.57-1.6-.95-.85-1.6-1.9-1.79-2.22-.19-.32-.02-.5.14-.66.14-.14.32-.38.48-.57.16-.19.21-.32.32-.54.11-.21.05-.4-.03-.56-.08-.16-.73-1.75-1-2.4-.26-.62-.53-.54-.73-.55l-.62-.01c-.22 0-.57.08-.87.4-.3.32-1.14 1.11-1.14 2.7s1.17 3.13 1.33 3.35c.16.21 2.3 3.51 5.57 4.92.78.34 1.39.55 1.86.7.78.25 1.49.22 2.05.13.63-.1 1.9-.78 2.17-1.54.27-.75.27-1.4.19-1.54-.08-.13-.3-.21-.62-.37Z"
        />
      </svg>
      <span>WhatsApp</span>
    </a>
  );
}
