/**
 * The groups of the requisites and their rows, read by both versions of the
 * page. A row's name is `legal.requisites.fields.<field>`, its value
 * `legal.requisites.values.<field>`.
 */
export type RequisitesLink = "email" | "phone" | "website";

export type RequisitesRow = { field: string; link?: RequisitesLink };

export type RequisitesSection = { id: string; rows: RequisitesRow[] };

export const REQUISITES_SECTIONS: RequisitesSection[] = [
  {
    id: "businessInfo",
    rows: [
      { field: "entrepreneur" },
      { field: "inn" },
      { field: "ogrnip" },
      { field: "registrationDate" },
      { field: "registrar" },
    ],
  },
  {
    id: "address",
    rows: [{ field: "legalAddress" }, { field: "postalAddress" }],
  },
  {
    id: "bankDetails",
    rows: [
      { field: "bank" },
      { field: "bik" },
      { field: "accountNumber" },
      { field: "correspondentAccount" },
    ],
  },
  {
    id: "contactInfo",
    rows: [
      { field: "email", link: "email" },
      { field: "phone", link: "phone" },
      { field: "website", link: "website" },
    ],
  },
];

const HREF_PREFIXES: Record<RequisitesLink, string> = {
  email: "mailto:",
  phone: "tel:",
  website: "",
};

/** The attributes of a row's link; the site opens in a new tab. */
export const requisitesLinkProps = (
  link: RequisitesLink,
  value: string
): { href: string; rel?: string; target?: string } => ({
  href: `${HREF_PREFIXES[link]}${value}`,
  ...(link === "website"
    ? { rel: "noopener noreferrer", target: "_blank" }
    : {}),
});
