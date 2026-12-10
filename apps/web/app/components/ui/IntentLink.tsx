import { Link, type LinkProps } from "react-router";

/** Instant prefetch on mouse hover, touch start or keyboard focus for zero-latency page transitions. */
export function IntentLink(props: Omit<LinkProps, "prefetch">) {
  return <Link {...props} prefetch="intent" />;
}
