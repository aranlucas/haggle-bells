import { z } from "zod";

const item = z
  .string()
  .max(500)
  .refine((s) => s.trim().length > 0 && !/[\r\n\u0085\u2028\u2029]/.test(s));
const items = z.array(item).min(1).max(10).optional();
const populated = (group: object) => Object.values(group).some(Boolean);

// Absent on plans saved before structured calls. Never truncate or discard a rule.
export const callFields = z.object({
  brief: z
    .strictObject({ questions: items, facts: items })
    .refine(populated)
    .optional(),
  permissions: z
    .strictObject({ allow: items, ask: items, deny: items })
    .refine(populated)
    .optional(),
});

export type CallFields = z.infer<typeof callFields>;

export function sections({ brief, permissions }: CallFields) {
  return [
    { title: "Questions", items: brief?.questions },
    { title: "Facts it may share", items: brief?.facts },
    { title: "Allowed", items: permissions?.allow },
    { title: "Ask the owner each time", items: permissions?.ask },
    { title: "Never allowed", items: permissions?.deny },
  ].flatMap(({ title, items }) =>
    items ? [title + ":\n" + items.map((item) => "- " + item).join("\n")] : [],
  );
}
