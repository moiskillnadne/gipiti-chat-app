import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import { CategoryView } from "@/components/site-v2/models/category-view";
import { LandingView } from "@/components/site-v2/models/landing/landing-view";
import { getModelLandingBySlug } from "@/lib/marketing/model-landings";
import { getSectionBySlug } from "@/lib/marketing/models-catalog";
import {
  buildModelSlugMetadata,
  buildModelSlugParams,
} from "@/lib/marketing/models-metadata";

export const dynamic = "force-static";
export const revalidate = 3600;
export const dynamicParams = false;

type ModelsSlugPageProps = {
  params: Promise<{ slug: string }>;
};

export const generateStaticParams = buildModelSlugParams;

export const generateMetadata = async ({
  params,
}: ModelsSlugPageProps): Promise<Metadata> => {
  const { slug } = await params;

  return buildModelSlugMetadata(slug);
};

export default async function ModelsSlugPage({
  params,
}: ModelsSlugPageProps): Promise<ReactElement> {
  const { slug } = await params;

  const section = getSectionBySlug(slug);
  if (section) {
    return <CategoryView section={section} />;
  }

  const landing = getModelLandingBySlug(slug);
  if (landing) {
    return <LandingView landing={landing} />;
  }

  notFound();
}
