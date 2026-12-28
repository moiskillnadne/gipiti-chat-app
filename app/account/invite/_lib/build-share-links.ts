export type ShareChannel = "telegram" | "vk" | "email";

export type ShareLink = { channel: ShareChannel; href: string };

/** Where each of the three share buttons of a desktop leads. */
export const buildShareLinks = ({
  link,
  text,
  emailSubject,
}: {
  link: string;
  text: string;
  emailSubject: string;
}): ShareLink[] => {
  const encodedLink = encodeURIComponent(link);
  const encodedText = encodeURIComponent(text);

  return [
    {
      channel: "telegram",
      href: `https://t.me/share/url?url=${encodedLink}&text=${encodedText}`,
    },
    { channel: "vk", href: `https://vk.com/share.php?url=${encodedLink}` },
    {
      channel: "email",
      href: `mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(`${text} ${link}`)}`,
    },
  ];
};
