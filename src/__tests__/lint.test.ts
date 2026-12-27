import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as iconv from "iconv-lite";
import { messageGenerate } from "../lint";
import message from "../message";

jest.mock("atom", () => ({
  Range: class {
    constructor(public start: number[], public end: number[]) {}
  }
}), { virtual: true });

jest.mock("../config", () => ({
  get: { option: { ShowUninitializedVariable: () => true, tempName: () => "linthsptmp" } }
}));

describe("未保存のソースの診断位置", () => {
  const curdir = fs.mkdtempSync(path.join(os.tmpdir(), "lint-hsp-"));
  const refname = path.join(curdir, "main.hsp");
  const file = path.join(curdir, "linthsptmp");
  const commondir = path.join(curdir, "common");

  beforeAll(() => {
    fs.mkdirSync(commondir);
    fs.writeFileSync(refname, "");
    fs.writeFileSync(file, "mes \"日本語\"\n  missing");
    fs.writeFileSync(path.join(commondir, "other.as"), " missing");
  });

  afterAll(() => fs.rmSync(curdir, { recursive: true, force: true }));

  async function locate(name?: string, line = 2) {
    const result = [new message("error", "error", { file: name, line, word: "missing" })];
    const messages = await messageGenerate(
      { success: true, result, location: [0, 0, 0], log: [] },
      { file, refname },
      { curdir, commondir, outname: "out", charset: "UTF-8" }
    );
    return messages![0].location;
  }

  it.each([undefined, refname, "main.hsp", file, "linthsptmp"])(
    "編集中の内容を読み、元のパスに位置を返す (%s)",
    async name => {
      expect(await locate(name)).toEqual({
        file: refname,
        position: { start: [1, 2], end: [1, 9] }
      });
    }
  );

  it("空ファイルの文字コードを推測しない", async () => {
    const empty = path.join(curdir, "empty.hsp");
    fs.writeFileSync(empty, "");
    expect(await locate(empty, 1)).toEqual({
      file: empty,
      position: { start: [0, 0], end: [0, 0] }
    });
  });

  it("指定された行がない場合は例外を投げない", async () => {
    expect((await locate(refname, 3)).file).toBe(refname);
  });

  it("Shift_JIS の場合も文字単位で位置を求める", async () => {
    const sjis = path.join(curdir, "sjis.hsp");
    fs.writeFileSync(sjis, iconv.encode("日本語 missing", "Shift_JIS"));
    expect((await locate(sjis, 1)).position).toEqual({
      start: [0, 4], end: [0, 11]
    });
  });

  it("common のファイルはそのファイルの内容を読む", async () => {
    expect(await locate("other.as", 1)).toEqual({
      file: path.join(commondir, "other.as"),
      position: { start: [0, 1], end: [0, 8] }
    });
  });
});
