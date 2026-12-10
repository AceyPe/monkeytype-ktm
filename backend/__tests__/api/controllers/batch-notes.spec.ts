import { describe, it, expect, beforeEach, vi } from "vitest";
import { setup } from "../../__testData__/controller-test";
import * as BatchNotesDal from "../../../src/dal/batch-notes";
import * as AdminUidsDal from "../../../src/dal/admin-uids";
import { ObjectId } from "mongodb";

const { mockApp, uid } = setup();

describe("Batch notes controller", () => {
  describe("get batch notes", () => {
    const getMock = vi.spyOn(BatchNotesDal, "get");

    beforeEach(() => {
      getMock.mockClear();
    });

    it("returns batch notes without authorization", async () => {
      const note: BatchNotesDal.DBBatchNote = {
        _id: new ObjectId(),
        version: "1.4.0",
        name: "Marathon warm-up",
        features: ["batch notes in the bell sidebar"],
        date: 1000,
      };
      getMock.mockResolvedValue([note]);

      const { body } = await mockApp.get("/batch-notes").expect(200);

      expect(body).toEqual({
        message: "Batch notes retrieved",
        data: [
          {
            _id: note._id.toHexString(),
            version: "1.4.0",
            name: "Marathon warm-up",
            features: ["batch notes in the bell sidebar"],
            date: 1000,
          },
        ],
      });
    });
  });

  describe("admin endpoints", () => {
    const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");
    const addMock = vi.spyOn(BatchNotesDal, "add");
    const updateMock = vi.spyOn(BatchNotesDal, "update");
    const removeMock = vi.spyOn(BatchNotesDal, "remove");
    const batchNoteId = new ObjectId().toHexString();
    const body = {
      version: "1.4.0",
      name: "Marathon warm-up",
      features: ["new feature"],
      fixes: ["fixed bug"],
      majorUpdates: ["big change"],
    };

    beforeEach(() => {
      vi.clearAllMocks();
      isAdminMock.mockResolvedValue(true);
      addMock.mockResolvedValue(batchNoteId);
      updateMock.mockResolvedValue();
      removeMock.mockResolvedValue();
    });

    it("creates a batch note", async () => {
      const { body: res } = await mockApp
        .post("/batch-notes")
        .set("Authorization", `Bearer ${uid}`)
        .send(body)
        .expect(200);

      expect(res).toEqual({
        message: "Batch note created",
        data: { batchNoteId },
      });
      expect(addMock).toHaveBeenCalledWith(body);
    });

    it("creates a batch note without the optional lists", async () => {
      const minimal = { version: "1.4.1", name: "Hotfix" };
      await mockApp
        .post("/batch-notes")
        .set("Authorization", `Bearer ${uid}`)
        .send(minimal)
        .expect(200);
      expect(addMock).toHaveBeenCalledWith(minimal);
    });

    it.each([
      ["an empty version", { ...body, version: "  " }],
      ["an empty name", { ...body, name: "" }],
      ["an empty list entry", { ...body, fixes: [" "] }],
      ["an unknown field", { ...body, extra: true }],
    ])("rejects %s", async (_label, payload) => {
      await mockApp
        .post("/batch-notes")
        .set("Authorization", `Bearer ${uid}`)
        .send(payload)
        .expect(422);
      expect(addMock).not.toHaveBeenCalled();
    });

    it("updates a batch note", async () => {
      await mockApp
        .put(`/batch-notes/${batchNoteId}`)
        .set("Authorization", `Bearer ${uid}`)
        .send(body)
        .expect(200);
      expect(updateMock).toHaveBeenCalledWith(batchNoteId, body);
    });

    it("deletes a batch note", async () => {
      await mockApp
        .delete(`/batch-notes/${batchNoteId}`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);
      expect(removeMock).toHaveBeenCalledWith(batchNoteId);
    });

    it.each([
      ["post", "/batch-notes"],
      ["put", `/batch-notes/${batchNoteId}`],
      ["delete", `/batch-notes/${batchNoteId}`],
    ] as const)("rejects non admins on %s %s", async (method, path) => {
      isAdminMock.mockResolvedValue(false);
      const req = mockApp[method](path).set("Authorization", `Bearer ${uid}`);
      if (method !== "delete") req.send(body);
      await req.expect(403);
      expect(addMock).not.toHaveBeenCalled();
      expect(updateMock).not.toHaveBeenCalled();
      expect(removeMock).not.toHaveBeenCalled();
    });

    it("rejects unauthenticated requests", async () => {
      await mockApp.post("/batch-notes").send(body).expect(401);
      expect(addMock).not.toHaveBeenCalled();
    });
  });
});
