import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { setup } from "../../__testData__/controller-test";
import * as PsaDal from "../../../src/dal/psa";
import * as AdminUidsDal from "../../../src/dal/admin-uids";
import * as Prometheus from "../../../src/utils/prometheus";
import { ObjectId } from "mongodb";

const { mockApp, uid } = setup();

describe("Psa Controller", () => {
  describe("get psa", () => {
    const getPsaMock = vi.spyOn(PsaDal, "get");
    const recordClientVersionMock = vi.spyOn(Prometheus, "recordClientVersion");

    afterEach(() => {
      getPsaMock.mockClear();
      recordClientVersionMock.mockClear();
    });

    it("get psas without authorization", async () => {
      //GIVEN
      const psaOne: PsaDal.DBPSA = {
        _id: new ObjectId(),
        message: "test2",
        date: 1000,
        level: 1,
        sticky: true,
      };
      const psaTwo: PsaDal.DBPSA = {
        _id: new ObjectId(),
        message: "test2",
        date: 2000,
        level: 2,
        sticky: false,
      };
      getPsaMock.mockResolvedValue([psaOne, psaTwo]);

      //WHEN
      const { body } = await mockApp.get("/psas").expect(200);

      //THEN
      expect(body).toEqual({
        message: "PSAs retrieved",
        data: [
          {
            _id: psaOne._id.toHexString(),
            date: 1000,
            level: 1,
            message: "test2",
            sticky: true,
          },
          {
            _id: psaTwo._id.toHexString(),
            date: 2000,
            level: 2,
            message: "test2",
            sticky: false,
          },
        ],
      });

      expect(recordClientVersionMock).toHaveBeenCalledWith("unknown");
    });
    it("get psas with authorization", async () => {
      await mockApp
        .get("/psas")
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);
    });

    it("get psas records x-client-version", async () => {
      await mockApp.get("/psas").set("x-client-version", "1.0").expect(200);

      expect(recordClientVersionMock).toHaveBeenCalledWith("1.0");
    });
    it("get psas records client-version", async () => {
      await mockApp.get("/psas").set("client-version", "2.0").expect(200);

      expect(recordClientVersionMock).toHaveBeenCalledWith("2.0");
    });
  });
  describe("admin endpoints", () => {
    const isAdminMock = vi.spyOn(AdminUidsDal, "isAdmin");
    const addMock = vi.spyOn(PsaDal, "add");
    const removeMock = vi.spyOn(PsaDal, "remove");
    const psaId = new ObjectId().toHexString();
    const body = { message: "server update tonight", level: 1, sticky: false };

    beforeEach(() => {
      vi.clearAllMocks();
      isAdminMock.mockResolvedValue(true);
      addMock.mockResolvedValue(psaId);
      removeMock.mockResolvedValue();
    });

    it("creates a psa", async () => {
      const { body: res } = await mockApp
        .post("/psas")
        .set("Authorization", `Bearer ${uid}`)
        .send(body)
        .expect(200);

      expect(res).toEqual({ message: "PSA created", data: { psaId } });
      expect(addMock).toHaveBeenCalledWith(body);
    });

    it("rejects an empty message", async () => {
      await mockApp
        .post("/psas")
        .set("Authorization", `Bearer ${uid}`)
        .send({ ...body, message: "   " })
        .expect(422);
      expect(addMock).not.toHaveBeenCalled();
    });

    it("rejects an unknown level", async () => {
      await mockApp
        .post("/psas")
        .set("Authorization", `Bearer ${uid}`)
        .send({ ...body, level: 5 })
        .expect(422);
      expect(addMock).not.toHaveBeenCalled();
    });

    it("deletes a psa", async () => {
      await mockApp
        .delete(`/psas/${psaId}`)
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);
      expect(removeMock).toHaveBeenCalledWith(psaId);
    });

    it.each([
      ["post", "/psas"],
      ["delete", `/psas/${psaId}`],
    ] as const)("rejects non admins on %s %s", async (method, path) => {
      isAdminMock.mockResolvedValue(false);
      const req = mockApp[method](path).set("Authorization", `Bearer ${uid}`);
      if (method === "post") req.send(body);
      await req.expect(403);
      expect(addMock).not.toHaveBeenCalled();
      expect(removeMock).not.toHaveBeenCalled();
    });

    it("rejects unauthenticated requests", async () => {
      await mockApp.post("/psas").send(body).expect(401);
      expect(addMock).not.toHaveBeenCalled();
    });
  });
});
