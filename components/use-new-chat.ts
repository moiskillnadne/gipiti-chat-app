"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { useSidebar } from "@/components/ui/sidebar";

/** Opens a new empty chat, closing the phone sidebar on the way. */
export const useNewChat = (): (() => void) => {
  const router = useRouter();
  const { setOpenMobile } = useSidebar();

  return useCallback(() => {
    setOpenMobile(false);
    router.push("/");
    router.refresh();
  }, [router, setOpenMobile]);
};
