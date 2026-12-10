import { initContract } from "@ts-rest/core";
import { z } from "zod";
import {
  BadgeDefinitionSchema,
  BadgeInputSchema,
} from "@monkeytype/schemas/badges";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
} from "./util/api";

export const GetBadgesResponseSchema = responseWithData(
  z.array(BadgeDefinitionSchema),
);
export type GetBadgesResponse = z.infer<typeof GetBadgesResponseSchema>;

export const CreateBadgeRequestSchema = BadgeInputSchema;
export type CreateBadgeRequest = z.infer<typeof CreateBadgeRequestSchema>;

export const CreateBadgeResponseSchema = responseWithData(
  BadgeDefinitionSchema,
);
export type CreateBadgeResponse = z.infer<typeof CreateBadgeResponseSchema>;

export const UpdateBadgeRequestSchema = BadgeInputSchema.extend({
  /** drops the animated style of a built-in badge */
  removeCustomStyle: z.boolean().optional(),
});
export type UpdateBadgeRequest = z.infer<typeof UpdateBadgeRequestSchema>;

export const BadgeIdParamsSchema = z.object({
  badgeId: z.string().regex(/^\d{1,9}$/),
});
export type BadgeIdParams = z.infer<typeof BadgeIdParamsSchema>;

export const BadgeHolderSchema = z.object({
  uid: z.string(),
  displayName: z.string(),
  email: z.string().optional(),
});
export type BadgeHolder = z.infer<typeof BadgeHolderSchema>;

export const GetBadgeHoldersResponseSchema = responseWithData(
  z.array(BadgeHolderSchema),
);
export type GetBadgeHoldersResponse = z.infer<
  typeof GetBadgeHoldersResponseSchema
>;

export const GrantBadgeRequestSchema = z.object({
  uid: z.string().min(1).max(128),
});
export type GrantBadgeRequest = z.infer<typeof GrantBadgeRequestSchema>;

export const RevokeBadgeParamsSchema = BadgeIdParamsSchema.extend({
  uid: z.string().min(1).max(128),
});
export type RevokeBadgeParams = z.infer<typeof RevokeBadgeParamsSchema>;

const adminMeta = meta({
  rateLimit: "badgesEdit",
  requirePermission: "admin",
});

const c = initContract();
export const badgesContract = c.router(
  {
    get: {
      summary: "get badges",
      description: "Get every badge that can be shown on profiles.",
      method: "GET",
      path: "",
      responses: {
        200: GetBadgesResponseSchema,
      },
      metadata: meta({
        rateLimit: "badgesGet",
        authenticationOptions: {
          isPublic: true,
        },
      }),
    },
    create: {
      summary: "create badge",
      description: "Create a new badge.",
      method: "POST",
      path: "",
      body: CreateBadgeRequestSchema.strict(),
      responses: {
        200: CreateBadgeResponseSchema,
      },
      metadata: adminMeta,
    },
    update: {
      summary: "update badge",
      description: "Edit the name, description or look of a badge.",
      method: "PATCH",
      path: "/:badgeId",
      pathParams: BadgeIdParamsSchema,
      body: UpdateBadgeRequestSchema.strict(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: adminMeta,
    },
    delete: {
      summary: "delete badge",
      description: "Delete a badge and take it away from everyone who has it.",
      method: "DELETE",
      path: "/:badgeId",
      pathParams: BadgeIdParamsSchema,
      body: c.noBody(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: adminMeta,
    },
    getHolders: {
      summary: "get badge holders",
      description: "List the users who have a badge.",
      method: "GET",
      path: "/:badgeId/users",
      pathParams: BadgeIdParamsSchema,
      responses: {
        200: GetBadgeHoldersResponseSchema,
      },
      metadata: meta({
        rateLimit: "badgesGet",
        requirePermission: "admin",
      }),
    },
    grant: {
      summary: "grant badge",
      description: "Give a badge to a user.",
      method: "POST",
      path: "/:badgeId/users",
      pathParams: BadgeIdParamsSchema,
      body: GrantBadgeRequestSchema.strict(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: adminMeta,
    },
    revoke: {
      summary: "revoke badge",
      description: "Take a badge away from a user.",
      method: "DELETE",
      path: "/:badgeId/users/:uid",
      pathParams: RevokeBadgeParamsSchema,
      body: c.noBody(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: adminMeta,
    },
  },
  {
    pathPrefix: "/badges",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "badges",
    }),
    commonResponses: CommonResponses,
  },
);
