import { strToU8, zipSync } from "fflate";

export type SchoolArchiveTable = {
  name: string;
  rows: unknown[];
};

export function createSchoolDataArchive(
  schoolName: string,
  subdomain: string,
  tables: SchoolArchiveTable[],
  exportedAt = new Date().toISOString(),
) {
  const files: Record<string, Uint8Array> = {};
  const tableCounts = Object.fromEntries(tables.map(({ name, rows }) => [name, rows.length]));

  files["README.txt"] = strToU8(
    [
      "Klasora school data archive",
      "",
      "The data folder contains one JSON file per school data table. Records keep their original IDs and relationships.",
      "The archive includes school profile data, school-linked account identities, and public database tables scoped to this school.",
      "Stored image data and image URLs are included in the records where they are saved.",
      "Authentication credentials and active login sessions are not included.",
      "This archive contains personal and financial information. Store and share it securely.",
      "Creating this archive does not modify or delete school records.",
      "",
    ].join("\n"),
  );
  files["manifest.json"] = strToU8(
    JSON.stringify(
      {
        format: "klasora-school-archive",
        format_version: 1,
        exported_at: exportedAt,
        school: { name: schoolName, subdomain },
        table_counts: tableCounts,
      },
      null,
      2,
    ),
  );

  for (const { name, rows } of tables) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      throw new Error(`Invalid school archive table name: ${name}`);
    }
    files[`data/${name}.json`] = strToU8(`${JSON.stringify(rows, null, 2)}\n`);
  }

  return zipSync(files, { level: 6 });
}
