"use client";

import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import Link from "next/link";
import { useEffect, useRef } from "react";

import {
  LogoAnthropic,
  LogoBFL,
  LogoGoogle,
  LogoOpenAI,
  LogoRecraft,
  LogoXai,
} from "@/components/icons/logos";

import { staggerContainer, staggerItem } from "./fade-in";

type StatItem = {
  value: number;
  suffix: string;
  label: string;
};

const stats: StatItem[] = [
  { value: 18, suffix: "", label: "AI-провайдеров" },
  { value: 70, suffix: "+", label: "AI-моделей" },
  { value: 500, suffix: "+", label: "пользователей" },
];

const providers = [
  { Logo: LogoOpenAI, name: "OpenAI" },
  { Logo: LogoGoogle, name: "Google" },
  { Logo: LogoAnthropic, name: "Anthropic" },
  { Logo: LogoXai, name: "xAI" },
  { Logo: LogoBFL, name: "BFL" },
  { Logo: LogoRecraft, name: "Recraft" },
];

const AnimatedCounter = ({
  value,
  suffix,
}: {
  value: number;
  suffix: string;
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  const motionVal = useMotionValue(0);
  const rounded = useTransform(motionVal, (latest) => Math.round(latest));
  const isInView = useInView(ref, { once: true, margin: "-100px 0px" });
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!isInView) {
      return;
    }
    // animate() is imperative, so MotionConfig does not reach it
    if (shouldReduceMotion) {
      motionVal.set(value);
      return;
    }
    animate(motionVal, value, { duration: 1.5, ease: "easeOut" });
  }, [isInView, motionVal, value, shouldReduceMotion]);

  useEffect(() => {
    const unsubscribe = rounded.on("change", (latest) => {
      if (ref.current) {
        ref.current.textContent = `${latest}${suffix}`;
      }
    });
    return unsubscribe;
  }, [rounded, suffix]);

  return (
    <span className="font-bold text-3xl text-white md:text-4xl" ref={ref}>
      0{suffix}
    </span>
  );
};

export const TrustBar = () => (
  <section
    className="border-zinc-800/50 border-y bg-zinc-900/30 px-4 py-16"
    data-section="trust_bar"
  >
    <div className="mx-auto max-w-6xl">
      {/* Stats row: on phones the three items take their own width and wrap rather than
          squeeze «пользователей» into a third of 288px; sm+ keeps the equal grid */}
      <div className="mb-12 flex flex-wrap justify-evenly gap-x-4 gap-y-6 sm:grid sm:grid-cols-3 sm:gap-8">
        {stats.map((stat) => (
          <div className="text-center" key={stat.label}>
            <AnimatedCounter suffix={stat.suffix} value={stat.value} />
            <p className="mt-1 text-sm text-zinc-500">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* Provider logos */}
      <motion.div
        className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4 sm:gap-x-10 lg:gap-x-16"
        initial="hidden"
        variants={staggerContainer}
        viewport={{ once: true, margin: "-50px" }}
        whileInView="visible"
      >
        {providers.map((provider) => (
          <motion.div
            className="flex items-center gap-2 text-zinc-500"
            key={provider.name}
            variants={staggerItem}
          >
            <provider.Logo size={24} />
            <span className="hidden text-sm md:inline">{provider.name}</span>
          </motion.div>
        ))}
      </motion.div>

      <div className="mt-10 text-center">
        <Link
          className="inline-flex items-center gap-2 text-indigo-400 text-sm transition-colors hover:text-indigo-300"
          href="/models"
        >
          Посмотреть все модели
          <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>
    </div>
  </section>
);
