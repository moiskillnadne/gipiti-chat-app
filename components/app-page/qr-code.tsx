import type { ReactElement } from "react";

/** What the code holds. A new address needs a new `QR_PATH`. */
export const QR_ADDRESS = "https://gipiti.ru/app";

// Made once with Core Image (error correction M), 27 modules a side.
export const QR_SIZE = 27;
export const QR_PATH =
  "M1 1h7v1h-7zM9 1h1v1h-1zM12 1h2v1h-2zM15 1h1v1h-1zM17 1h1v1h-1zM19 1h7v1h-7zM1 2h1v1h-1zM7 2h1v1h-1zM11 2h5v1h-5zM17 2h1v1h-1zM19 2h1v1h-1zM25 2h1v1h-1zM1 3h1v1h-1zM3 3h3v1h-3zM7 3h1v1h-1zM9 3h2v1h-2zM12 3h3v1h-3zM16 3h1v1h-1zM19 3h1v1h-1zM21 3h3v1h-3zM25 3h1v1h-1zM1 4h1v1h-1zM3 4h3v1h-3zM7 4h1v1h-1zM11 4h1v1h-1zM14 4h2v1h-2zM17 4h1v1h-1zM19 4h1v1h-1zM21 4h3v1h-3zM25 4h1v1h-1zM1 5h1v1h-1zM3 5h3v1h-3zM7 5h1v1h-1zM10 5h3v1h-3zM14 5h2v1h-2zM19 5h1v1h-1zM21 5h3v1h-3zM25 5h1v1h-1zM1 6h1v1h-1zM7 6h1v1h-1zM9 6h1v1h-1zM12 6h1v1h-1zM19 6h1v1h-1zM25 6h1v1h-1zM1 7h7v1h-7zM9 7h1v1h-1zM11 7h1v1h-1zM13 7h1v1h-1zM15 7h1v1h-1zM17 7h1v1h-1zM19 7h7v1h-7zM10 8h1v1h-1zM13 8h1v1h-1zM15 8h2v1h-2zM1 9h1v1h-1zM3 9h1v1h-1zM7 9h2v1h-2zM11 9h1v1h-1zM13 9h1v1h-1zM16 9h1v1h-1zM20 9h1v1h-1zM23 9h1v1h-1zM25 9h1v1h-1zM1 10h2v1h-2zM4 10h2v1h-2zM8 10h2v1h-2zM11 10h2v1h-2zM15 10h3v1h-3zM19 10h2v1h-2zM22 10h1v1h-1zM24 10h2v1h-2zM1 11h2v1h-2zM5 11h3v1h-3zM9 11h1v1h-1zM11 11h1v1h-1zM13 11h6v1h-6zM22 11h2v1h-2zM25 11h1v1h-1zM1 12h2v1h-2zM4 12h3v1h-3zM9 12h4v1h-4zM16 12h3v1h-3zM20 12h1v1h-1zM22 12h1v1h-1zM1 13h1v1h-1zM4 13h6v1h-6zM12 13h2v1h-2zM17 13h1v1h-1zM19 13h2v1h-2zM25 13h1v1h-1zM2 14h3v1h-3zM8 14h1v1h-1zM10 14h1v1h-1zM13 14h1v1h-1zM15 14h2v1h-2zM18 14h3v1h-3zM24 14h2v1h-2zM1 15h3v1h-3zM5 15h3v1h-3zM11 15h1v1h-1zM13 15h4v1h-4zM18 15h2v1h-2zM22 15h2v1h-2zM25 15h1v1h-1zM5 16h2v1h-2zM9 16h1v1h-1zM11 16h3v1h-3zM20 16h3v1h-3zM1 17h3v1h-3zM5 17h1v1h-1zM7 17h3v1h-3zM14 17h2v1h-2zM17 17h5v1h-5zM24 17h1v1h-1zM9 18h3v1h-3zM14 18h1v1h-1zM17 18h1v1h-1zM21 18h1v1h-1zM25 18h1v1h-1zM1 19h7v1h-7zM9 19h1v1h-1zM12 19h1v1h-1zM17 19h1v1h-1zM19 19h1v1h-1zM21 19h1v1h-1zM25 19h1v1h-1zM1 20h1v1h-1zM7 20h1v1h-1zM11 20h1v1h-1zM14 20h1v1h-1zM16 20h2v1h-2zM21 20h1v1h-1zM24 20h1v1h-1zM1 21h1v1h-1zM3 21h3v1h-3zM7 21h1v1h-1zM11 21h4v1h-4zM16 21h6v1h-6zM25 21h1v1h-1zM1 22h1v1h-1zM3 22h3v1h-3zM7 22h1v1h-1zM10 22h1v1h-1zM13 22h1v1h-1zM18 22h1v1h-1zM21 22h1v1h-1zM23 22h2v1h-2zM1 23h1v1h-1zM3 23h3v1h-3zM7 23h1v1h-1zM9 23h1v1h-1zM11 23h1v1h-1zM13 23h3v1h-3zM17 23h2v1h-2zM20 23h3v1h-3zM24 23h2v1h-2zM1 24h1v1h-1zM7 24h1v1h-1zM12 24h2v1h-2zM15 24h3v1h-3zM19 24h3v1h-3zM1 25h7v1h-7zM9 25h1v1h-1zM11 25h1v1h-1zM14 25h2v1h-2zM17 25h1v1h-1zM19 25h1v1h-1zM22 25h1v1h-1zM25 25h1v1h-1z";

export const QrCode = ({
  label,
  className,
}: {
  label: string;
  className?: string;
}): ReactElement => (
  <svg
    className={className}
    height={164}
    role="img"
    shapeRendering="crispEdges"
    viewBox={`-1 -1 ${QR_SIZE + 2} ${QR_SIZE + 2}`}
    width={164}
  >
    <title>{label}</title>
    <title>{label}</title>
    <path d={QR_PATH} fill="var(--ink)" />
  </svg>
);
