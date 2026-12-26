"use client";

import {
  type ChangeEvent,
  type Dispatch,
  type DragEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";
import { useAttachmentUpload } from "./use-attachment-upload";

type UseComposerFilesOptions = {
  canAttachFiles: boolean;
  isPdfSupported: boolean;
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  /** Published for the model selector: a file is still uploading. */
  uploadsPendingRef?: { current: boolean };
};

export type AttachPickOptions = {
  /** Open the camera for one shot instead of the file list. */
  isCamera?: boolean;
};

type UseComposerFiles = {
  uploadQueue: ReturnType<typeof useAttachmentUpload>["uploadQueue"];
  isDragging: boolean;
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleAttachPick: (accept: string, options?: AttachPickOptions) => void;
  handleDragEnter: (event: DragEvent<HTMLFormElement>) => void;
  handleDragLeave: (event: DragEvent<HTMLFormElement>) => void;
  handleDragOver: (event: DragEvent<HTMLFormElement>) => void;
  handleDrop: (event: DragEvent<HTMLFormElement>) => Promise<void>;
};

/**
 * The composer's file intake: the picker, drag and drop, and the PDF rule. The
 * upload itself is `useAttachmentUpload`.
 */
export const useComposerFiles = ({
  canAttachFiles,
  isPdfSupported,
  setAttachments,
  fileInputRef,
  uploadsPendingRef,
}: UseComposerFilesOptions): UseComposerFiles => {
  const tInput = useTranslations("chat.input");
  const dragCounterRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const { uploadQueue, uploadAttachments } =
    useAttachmentUpload(setAttachments);

  useEffect(() => {
    if (uploadsPendingRef) {
      uploadsPendingRef.current = uploadQueue.length > 0;
    }
  }, [uploadQueue.length, uploadsPendingRef]);

  // A model that rejects PDFs must not receive one, however it was added.
  const dropUnsupportedPdfs = useCallback(
    (files: File[]): File[] => {
      if (isPdfSupported) {
        return files;
      }
      const acceptedFiles = files.filter(
        (file) => file.type !== "application/pdf"
      );
      if (acceptedFiles.length < files.length) {
        toast.warning(tInput("pdfNotSupported"));
      }
      return acceptedFiles;
    },
    [isPdfSupported, tInput]
  );

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const files = dropUnsupportedPdfs(Array.from(event.target.files || []));
      await uploadAttachments(files);
      if (event.target) {
        event.target.value = "";
      }
    },
    [dropUnsupportedPdfs, uploadAttachments]
  );

  const handleAttachPick = useCallback(
    (accept: string, { isCamera = false }: AttachPickOptions = {}) => {
      const fileInput = fileInputRef.current;
      if (!fileInput) {
        return;
      }
      // One input serves every source, so each pick sets all it depends on.
      fileInput.setAttribute("accept", accept);
      if (isCamera) {
        fileInput.setAttribute("capture", "environment");
      } else {
        fileInput.removeAttribute("capture");
      }
      fileInput.multiple = !isCamera;
      fileInput.click();
    },
    [fileInputRef]
  );

  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLFormElement>) => {
      if (!canAttachFiles) {
        return;
      }
      if (!event.dataTransfer?.types?.includes("Files")) {
        return;
      }
      event.preventDefault();
      dragCounterRef.current += 1;
      setIsDragging(true);
    },
    [canAttachFiles]
  );

  const handleDragLeave = useCallback(
    (event: DragEvent<HTMLFormElement>) => {
      if (!canAttachFiles) {
        return;
      }
      event.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragging(false);
      }
    },
    [canAttachFiles]
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLFormElement>) => {
      if (!canAttachFiles) {
        return;
      }
      if (event.dataTransfer?.types?.includes("Files")) {
        event.preventDefault();
      }
    },
    [canAttachFiles]
  );

  const handleDrop = useCallback(
    async (event: DragEvent<HTMLFormElement>) => {
      if (!canAttachFiles) {
        return;
      }
      event.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);
      const files = dropUnsupportedPdfs(
        Array.from(event.dataTransfer?.files ?? [])
      );
      await uploadAttachments(files);
    },
    [canAttachFiles, dropUnsupportedPdfs, uploadAttachments]
  );

  return {
    uploadQueue,
    isDragging,
    handleFileChange,
    handleAttachPick,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  };
};
