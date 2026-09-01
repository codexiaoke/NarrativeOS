/**
 * Structured creator Agents may legitimately spend close to the configured
 * provider timeout generating and validating a candidate. Keep ordinary
 * Kernel queries on the short default timeout while allowing these explicit
 * long-running requests to return their real result instead of reporting a
 * false failure while the Kernel continues in the background.
 */
export const AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS = 180_000;
