import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

/** Decorative line icons: they sit beside text that already says the same. */
function LineIcon({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.6}
      viewBox="0 0 24 24"
      {...props}
    >
      {children}
    </svg>
  );
}

export function KeyIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx={8} cy={15} r={4} />
      <path d="m11 12 9-9M16 7l3 3M14 9l2 2" />
    </LineIcon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect height={13} rx={2} width={13} x={9} y={9} />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </LineIcon>
  );
}

export function DotsIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx={12} cy={5} r={1} />
      <circle cx={12} cy={12} r={1} />
      <circle cx={12} cy={19} r={1} />
    </LineIcon>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect height={10} rx={2} width={16} x={4} y={11} />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </LineIcon>
  );
}

export function BanIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx={12} cy={12} r={9} />
      <path d="m5.6 5.6 12.8 12.8" />
    </LineIcon>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z" />
    </LineIcon>
  );
}

export function CheckMarkIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="m5 12 5 5 9-10" />
    </LineIcon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="m9 6 6 6-6 6" />
    </LineIcon>
  );
}

export function ArrowRightLineIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </LineIcon>
  );
}

export function WarnTriangleIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 4 2.5 20h19z" />
      <path d="M12 10v5M12 18v.01" />
    </LineIcon>
  );
}
