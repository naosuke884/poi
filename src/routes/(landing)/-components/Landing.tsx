import { SiteFooter } from "@/components/SiteFooter";

import { FeatureSections } from "./FeatureSections";
import { LandingHero } from "./LandingHero";

import classes from "./Landing.module.css";

export function Landing() {
  return (
    <div class={classes.page}>
      <LandingHero />
      <FeatureSections />
      <SiteFooter />
    </div>
  );
}
