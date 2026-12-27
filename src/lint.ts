"use babel";
import { Range } from "atom";
import { Message, LintResult } from "atom/linter";
import * as iconv from "iconv-lite";
import * as encoding from "encoding-japanese";
import * as path from "path";
import * as fs from "fs";
import { promisify } from "util";
import { IResult } from "./potage";
import { get } from "./config";
import { Dist } from "./dist";
import { HspcParam } from "./hspc";
import message from "./message";
import { readLink } from "./link";
import { cnvUnixPath } from "./wine";

/**
 * 正規表現の特殊文字をエスケープする。
 * @param word エスケープされる文字
 */
const regExpWordEscape = (word: string) =>
  word.replace(/[*+.?^$\-\|\/\\¥()\[\]{}]/g, v => "\\" + v);

/**
 * バッファ内容からコードページを推測して、string型へデコードします。
 * @param buffer 変換されるバッファ変数
 */
const bufferToString = (buffer: Buffer): string => {
  if (buffer.length === 0) return "";
  const charset = encoding.detect(buffer);
  if (typeof charset !== "string" || !iconv.encodingExists(charset))
    throw new Error("Not support codepage");
  return iconv.decode(buffer, charset);
};

/**
 * location.fileから、ファイルパス
 */
const readFile = async (
  location: message["location"],
  dist: Dist,
  hspcParam: HspcParam
): Promise<{ file: string; buffer: Buffer }> => {
  const read = promisify(fs.readFile);
  const curdir = hspcParam.unix?.curdir || hspcParam.curdir;
  const commondir = hspcParam.unix?.commondir || hspcParam.commondir;

  const reported = location.file && dist.wine
    ? await readLink(await cnvUnixPath(location.file))
    : location.file;
  const file = path.resolve(curdir, reported || dist.file);

  // 未保存の変更がある場合、コンパイルした一時ファイルから位置を求め、
  // エディタには元のファイル名を返す。
  if (!reported || !path.relative(file, dist.refname) || !path.relative(file, dist.file))
    return { file: dist.refname, buffer: await read(dist.file) };

  if (path.isAbsolute(reported)) return { file, buffer: await read(file) };

  try {
    return { file, buffer: await read(file) };
  } catch (error) {
    const common = path.resolve(commondir, reported);
    return { file: common, buffer: await read(common) };
  }
};

/**
 * wordの座標を求めます。
 */
const getRange = (location: message["location"], buffer: Buffer): Range => {
  if (location.line) {
    const line = bufferToString(buffer).split("\n")[location.line - 1];
    if (line === undefined) return new Range();
    if (location.word) {
      const column = line.search(RegExp(regExpWordEscape(location.word), "ig"));

      if (column >= 0)
        return new Range(
          [location.line - 1, column],
          [location.line - 1, column + location.word.length]
        );
      else
        return new Range(
          [location.line - 1, 0],
          [location.line - 1, line.length]
        );
    } else
      return new Range(
        [location.line - 1, 0],
        [location.line - 1, line.length]
      );
  }
  return new Range();
};

/**
 * 位置情報が得られる場合、その位置情報を返します。
 */
const searchLocation = async (
  source: message,
  dist: Dist,
  hspcParam: HspcParam
): Promise<Message["location"]> => {
  let position: Range;
  const { file, buffer } = await readFile(source.location, dist, hspcParam);
  position = getRange(source.location, buffer);
  return {
    file,
    position
  };
};

export const messageGenerate = async (
  source: IResult,
  dist: Dist,
  hspcParam: HspcParam
): Promise<LintResult> => {
  if (!source.success) return null;
  const result: LintResult = [];
  const f = get.option.ShowUninitializedVariable();
  for (const item of source.result as message[]) {
    if (
      !f &&
      item.severity === "info" &&
      item.excerpt === "未初期化の変数があります"
    )
      continue;
    const description =
      item.location.err !== undefined
        ? `${item.location.word} (error:${item.location.err})`
        : item.location.word;
    result.push({
      excerpt: item.excerpt,
      location: await searchLocation(item, dist, hspcParam),
      severity: item.severity,
      description
    });
  }
  return result;
};
