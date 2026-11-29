"use client";

import { motion } from "framer-motion";
import { useEffect } from "react";

type HistorySentinelProps = {
  onInViewChange: (isInView: boolean) => void;
};

/**
 * Reports whether it is on screen. framer-motion calls neither callback when
 * the element unmounts, so the "in view" state is reset here, or it would stay
 * true after the list is replaced by a loading or error line.
 */
export const HistorySentinel = ({
  onInViewChange,
}: HistorySentinelProps): React.JSX.Element => {
  useEffect(() => () => onInViewChange(false), [onInViewChange]);

  return (
    <motion.div
      onViewportEnter={() => onInViewChange(true)}
      onViewportLeave={() => onInViewChange(false)}
    />
  );
};
