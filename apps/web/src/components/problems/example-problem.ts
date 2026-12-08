import type { Challenge } from "@/lib/api/types";

/** Contoh soal bawaan v2 agar guru dapat langsung mencoba editor dengan soal lengkap. */
export const EXAMPLE_PROBLEM: { title: string; story: string; challenge: Challenge } = {
  title: "Nilai rapor",
  story:
    'Sekolah menetapkan batas ketuntasan minimal (KKM) sebesar 75. Jika nilai siswa minimal 75, hasilnya "tuntas". Jika kurang dari 75, hasilnya "remedial".',
  challenge: {
    prompt: 'Buat fungsi statusNilai(nilai) yang mengembalikan "tuntas" jika nilai minimal 75, atau "remedial" jika kurang dari 75.',
    hint: "Gunakan blok jika dengan perbandingan nilai >= 75.",
    toolbox: ["variabel", "logika", "jika"],
    blockKey: null,
    allowCode: true,
    code: {
      fn: "statusNilai",
      params: ["nilai"],
      starter: "function statusNilai(nilai) {\n  // tulis kodemu di sini\n  \n}\n",
      reference:
        'function statusNilai(nilai) {\n  if (nilai >= 75) {\n    return "tuntas";\n  }\n  return "remedial";\n}\n',
      tests: [
        { args: [80], expected: "tuntas", example: true },
        { args: [75], expected: "tuntas", example: true },
        { args: [74], expected: "remedial", example: false },
        { args: [0], expected: "remedial", example: false },
      ],
    },
  },
};
