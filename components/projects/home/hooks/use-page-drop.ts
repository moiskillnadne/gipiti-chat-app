import { type DragEvent, useState } from "react";

export type PageDrop = {
  isDragging: boolean;
  handlers: {
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
};

const hasFiles = (event: DragEvent<HTMLElement>): boolean =>
  event.dataTransfer?.types?.includes("Files") ?? false;

/**
 * Files dropped anywhere on the page. A drop the composer takes for itself
 * (it has already called `preventDefault`) is left to it.
 */
export const usePageDrop = (onFiles: (files: File[]) => void): PageDrop => {
  const [isDragging, setIsDragging] = useState(false);

  return {
    isDragging,
    handlers: {
      onDragOver: (event) => {
        if (!hasFiles(event)) {
          return;
        }
        setIsDragging(!event.defaultPrevented);
        event.preventDefault();
      },
      onDragLeave: (event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) {
          setIsDragging(false);
        }
      },
      onDrop: (event) => {
        setIsDragging(false);
        if (event.defaultPrevented || !hasFiles(event)) {
          return;
        }
        event.preventDefault();
        onFiles(Array.from(event.dataTransfer.files));
      },
    },
  };
};
