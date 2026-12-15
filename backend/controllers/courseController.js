import path from "path";
import os from "os";
import fs, { promises as fsp } from "fs";
import { execFile } from "child_process";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import sharp from "sharp";
import {
  Server,
  User,
  CourseFolder,
  Lecture,
  Section,
  Course,
  PathFile,
  Instructor,
} from "../models/index.js";
import ffprobe from "@ffprobe-installer/ffprobe";
import { ASSETS_PATH } from "../config/path.js";
import {
  arquivoIgnorado,
  autorDoCurso,
  descobrirCursos,
  lerCurso,
  pastaIgnorada,
} from "../utils/metadados.js";
const isWindows = os.platform() === "win32";
const ffprobePath = ffprobe.path;
const pathCache = {
  entries: new Map(),
  reset() {
    this.entries = new Map();
  },
  async getPathId(filePath) {
    const existingPathFile = await PathFile.findOne({
      where: { path: filePath },
    });

    if (existingPathFile) {
      this.entries.set(filePath, existingPathFile.id);
      return existingPathFile.id;
    }

    if (this.entries.has(filePath)) {
      return this.entries.get(filePath);
    }

    const newId = uuidv4();
    this.entries.set(filePath, newId);
    return newId;
  },
  getAllEntries() {
    return Array.from(this.entries.entries()).map(([path, id]) => ({
      id: id,
      path: path,
    }));
  },
};
const durationCache = {
  cache: new Map(),
  async initialize() {
    this.cache = new Map();
  },
  get(filePath) {
    if (!this.cache.has(filePath) || !fs.existsSync(filePath)) {
      return null;
    }

    const stats = fs.statSync(filePath);
    const cached = this.cache.get(filePath);

    if (cached.size === stats.size && cached.mtime === stats.mtime.getTime()) {
      return cached.duration;
    }

    return null;
  },
  set(filePath, duration) {
    if (!fs.existsSync(filePath)) return;

    const stats = fs.statSync(filePath);
    this.cache.set(filePath, {
      size: stats.size,
      mtime: stats.mtime.getTime(),
      duration,
    });
  },
  async save() {},
};

const normalizePath = (inputPath) => {
  if (!inputPath) return isWindows ? "C:\\" : "/";
  if (isWindows) {
    if (inputPath.match(/^[A-Za-z]:$/)) {
      return `${inputPath}\\`;
    }
    const normalized = path.normalize(inputPath);
    return normalized.endsWith("\\") ? normalized : `${normalized}\\`;
  }
  return path.normalize(inputPath);
};

// Áudio entra como aula igual ao vídeo (mesmo player, duração e progresso):
// a tag <video> do navegador toca mp3, m4a, opus, ogg e wav.
const VIDEO_EXT = new Set([
  ".mp4", ".mkv", ".avi", ".mov",
  ".mp3", ".m4a", ".aac", ".opus", ".ogg", ".oga", ".wav", ".flac",
]);
const SUB_EXT = new Set([".vtt", ".srt"]);
// Qualquer outro arquivo numerado é material (zip, pdf, rar, abr, obj, psd...).
// Só ficam de fora os que o sistema operacional cria sozinho.

const naturalSort = (files) => {
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  return files.sort((a, b) => collator.compare(a, b));
};

const cleanName = (filename) => {
  return filename
    .replace(/^\d+[\d.-]*\s*[-.]?\s*/, "")
    .replace(/\.[^.]+$/, "")
    .trim();
};

// dispositivo:inode. Renomear um arquivo ou pasta preserva o inode, então
// este par identifica o mesmo conteúdo mesmo depois que o nome muda. Só é
// estável dentro do mesmo sistema de arquivos, que é o caso de uma biblioteca
// num disco só.
const sourceIdOf = (targetPath) => {
  try {
    const stats = fs.statSync(targetPath);
    return `${stats.dev}:${stats.ino}`;
  } catch {
    return null;
  }
};

const parseBaseNumber = (filename) => {
  const match = filename.match(/^(\d+)/);
  return match ? parseInt(match[1], 10) : null;
};


const subpastas = (dir) =>
  naturalSort(
    fs.readdirSync(dir).filter((f) => {
      if (pastaIgnorada(f)) return false;
      try {
        return fs.statSync(path.join(dir, f)).isDirectory();
      } catch {
        return false;
      }
    }),
  );

const temArquivoReconhecido = (dir) => {
  try {
    return fs.readdirSync(dir).some((f) => {
      if (arquivoIgnorado(f)) return false;
      try {
        return fs.statSync(path.join(dir, f)).isFile();
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
};

// Um curso pode ter dois níveis (módulo > aulas) ou três (módulo > unidade >
// aulas), e os dois podem conviver na mesma biblioteca. A decisão é por pasta:
// módulo sem subpastas continua sendo a seção; módulo com subpastas vira um
// agrupamento e cada subpasta vira uma seção.
//
// O nome interno da seção é o caminho relativo ao curso, então tudo que já
// montava caminho com path.join(curso, seção) segue funcionando.
const enumerarSecoes = (directory) => {
  const resultado = [];

  for (const modulo of subpastas(directory)) {
    const moduloPath = path.join(directory, modulo);
    const moduloOrder = parseBaseNumber(modulo) || 0;
    const filhas = subpastas(moduloPath);

    if (filhas.length === 0) {
      resultado.push({
        rel: modulo,
        cleanedName: cleanName(modulo),
        order: moduloOrder,
        groupName: null,
        groupOrder: moduloOrder,
      });
      continue;
    }

    // Arquivos soltos no módulo que também tem subpastas não podem sumir:
    // viram uma seção própria, dentro do mesmo agrupamento.
    if (temArquivoReconhecido(moduloPath)) {
      resultado.push({
        rel: modulo,
        cleanedName: cleanName(modulo),
        order: moduloOrder,
        groupName: cleanName(modulo),
        groupOrder: moduloOrder,
      });
    }

    for (const filha of filhas) {
      resultado.push({
        rel: path.join(modulo, filha),
        cleanedName: cleanName(filha),
        order: parseBaseNumber(filha) || 0,
        groupName: cleanName(modulo),
        groupOrder: moduloOrder,
      });
    }
  }

  return resultado;
};

// Chave do agrupamento: o prefixo numérico completo ("08.01", "05.1", "00"),
// para que 08.01, 08.02 e 08.03 não caiam todos na aula 8. Arquivo sem número
// no início continua fora das aulas (o curso precisa estar numerado).
const chaveDoArquivo = (filename) => {
  const match = filename.match(/^(\d+(?:[.-]\d+)*)/);
  return match ? match[1] : null;
};

// Recebe os arquivos já em ordem natural. Dois vídeos com a mesma chave viram
// aulas separadas (antes o segundo substituía o primeiro). PDFs, txt, zip etc.
// com a mesma chave continuam como anexo da aula. As chaves do Map devolvido
// são a posição (1, 2, 3...) na ordem natural, usada como "order" da aula.
const groupFiles = (files) => {
  const porChave = new Map();
  const lista = [];
  files.forEach((file) => {
    const ext = path.extname(file).toLowerCase();
    if (arquivoIgnorado(file)) return;
    const chave = chaveDoArquivo(file);
    if (chave === null) return;
    let group = porChave.get(chave);
    if (
      VIDEO_EXT.has(ext) &&
      group &&
      group.main &&
      VIDEO_EXT.has(path.extname(group.main).toLowerCase())
    ) {
      group = null;
    }
    if (!group) {
      group = { main: null, contents: [], subtitles: [] };
      porChave.set(chave, group);
      lista.push(group);
    }
    if (VIDEO_EXT.has(ext)) {
      if (group.main) group.contents.push(group.main);
      group.main = file;
    } else if (SUB_EXT.has(ext)) {
      group.subtitles.push(file);
    } else if (!group.main) {
      group.main = file;
    } else {
      group.contents.push(file);
    }
  });
  const groups = new Map();
  lista.forEach((group, index) => {
    naturalSort(group.contents);
    groups.set(index + 1, group);
  });
  return groups;
};

// Só arquivos: uma seção que também tem subpastas (módulo com unidades) não
// pode tratar o nome de uma subpasta como aula.
const arquivosDaPasta = (dir) =>
  naturalSort(
    fs.readdirSync(dir).filter((f) => {
      try {
        return fs.statSync(path.join(dir, f)).isFile();
      } catch {
        return false;
      }
    }),
  );

const getVideoDurations = async (filePaths) => {
  const existingFiles = filePaths.filter((fp) => fs.existsSync(fp));

  const results = {};
  const filesToProcess = [];

  for (const filePath of existingFiles) {
    const cachedDuration = durationCache.get(filePath);
    if (cachedDuration !== null) {
      results[filePath] = cachedDuration;
    } else {
      filesToProcess.push(filePath);
    }
  }

  const concurrencyLimit = 10;

  for (let i = 0; i < filesToProcess.length; i += concurrencyLimit) {
    const chunk = filesToProcess.slice(i, i + concurrencyLimit);
    const promises = chunk.map((filePath) => {
      return new Promise((resolve) => {
        // execFile com argumentos em lista, sem shell: aspas, $() ou crases
        // no nome do arquivo não viram comandos
        execFile(
          ffprobePath,
          [
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            filePath,
          ],
          (error, stdout) => {
            if (error) {
              console.error(`Error getting duration for ${filePath}:`, error);
              results[filePath] = 0;
            } else {
              const duration = parseFloat(stdout.trim()) || 0;
              results[filePath] = duration;
              durationCache.set(filePath, duration);
            }
            resolve();
          },
        );
      });
    });

    await Promise.all(promises);
  }

  await durationCache.save();

  return results;
};

const updateSectionDuration = async (sectionId) => {
  const lectures = await Lecture.findAll({
    where: { SectionId: sectionId },
  });

  const totalDuration = lectures.reduce(
    (sum, lecture) => sum + (lecture.duration || 0),
    0,
  );

  await Section.update(
    { duration: totalDuration },
    { where: { id: sectionId } },
  );

  return totalDuration;
};

const updateCourseDuration = async (courseId) => {
  const sections = await Section.findAll({
    where: { CourseId: courseId },
  });

  const totalDuration = sections.reduce(
    (sum, section) => sum + (section.duration || 0),
    0,
  );

  await Course.update({ duration: totalDuration }, { where: { id: courseId } });

  return totalDuration;
};

const collectPathIdsForLecture = (lecture) => {
  const pathIds = new Set();

  if (lecture.content && Array.isArray(lecture.content)) {
    lecture.content.forEach((item) => {
      if (item.pathId) pathIds.add(item.pathId);
    });
  }

  if (lecture.subtitles && Array.isArray(lecture.subtitles)) {
    lecture.subtitles.forEach((item) => {
      if (item.pathId) pathIds.add(item.pathId);
    });
  }

  return Array.from(pathIds);
};

const collectPathIdsForSection = async (sectionId) => {
  const lectures = await Lecture.findAll({ where: { SectionId: sectionId } });

  const pathIds = new Set();
  lectures.forEach((lecture) => {
    collectPathIdsForLecture(lecture).forEach((id) => pathIds.add(id));
  });

  return Array.from(pathIds);
};

// Capa do curso: a imagem da _curso vira um .avif em /data/assets. O nome do
// arquivo gerado leva um resumo do caminho, do tamanho e da data da imagem, então
// a conversão só se repete quando a imagem muda. A pasta dos cursos continua
// só leitura.
const PREFIXO_CAPA = "capa-";
const aplicarCapa = async (course, capa) => {
  const atual = course.photo || null;
  const apagarGerada = async (foto) => {
    if (!foto || !foto.startsWith(`/assets/${PREFIXO_CAPA}`)) return;
    const arquivo = path.join(ASSETS_PATH, path.basename(foto));
    await fsp.unlink(arquivo).catch(() => {});
  };

  if (!capa) {
    if (atual) {
      await apagarGerada(atual);
      await course.update({ photo: null });
    }
    return;
  }

  let stats;
  try {
    stats = fs.statSync(capa);
  } catch {
    return;
  }
  const resumo = crypto
    .createHash("sha1")
    .update(`${capa}|${stats.size}|${stats.mtimeMs}`)
    .digest("hex")
    .slice(0, 12);
  const nome = `${PREFIXO_CAPA}${course.id}-${resumo}.avif`;
  const destino = path.join(ASSETS_PATH, nome);
  const foto = `/assets/${nome}`;

  if (atual === foto && fs.existsSync(destino)) return;

  try {
    await fsp.mkdir(ASSETS_PATH, { recursive: true });
    await sharp(capa)
      .rotate()
      .resize({ width: 1280, height: 720, fit: "inside", withoutEnlargement: true })
      .avif({ quality: 55, effort: 4 })
      .toFile(destino);
  } catch (error) {
    console.error(`Não foi possível converter a capa ${capa}:`, error.message);
    return;
  }

  if (atual !== foto) await apagarGerada(atual);
  await course.update({ photo: foto });
};

// Autor do curso, vindo do curso.yaml ou da _autor mais próxima. É o único
// jeito de definir autor: o painel não edita mais.
const aplicarAutor = async (course, autor) => {
  const atuais = await course.getInstructors({ attributes: ["id", "name"] });

  if (!autor) {
    if (atuais.length) await course.setInstructors([]);
    return;
  }

  let instrutor = await Instructor.findOne({ where: { name: autor.nome } });
  if (!instrutor) {
    instrutor = await Instructor.create({
      name: autor.nome,
      description: autor.descricao,
    });
  } else if (autor.descricao && instrutor.description !== autor.descricao) {
    await instrutor.update({ description: autor.descricao });
  }

  if (atuais.length !== 1 || atuais[0].id !== instrutor.id) {
    await course.setInstructors([instrutor.id]);
  }
};

// Autor que ficou sem nenhum curso (renomeado no autor.yaml, removido da
// pasta...) não tem mais de onde vir.
const removerAutoresSemCurso = async () => {
  const todos = await Instructor.findAll({
    include: [{ model: Course, as: "courses", attributes: ["id"] }],
  });
  for (const instrutor of todos) {
    if (!instrutor.courses?.length) await instrutor.destroy();
  }
};

const syncCourseDirectory = async (
  coursedirectory,
  courseFolderId,
  { meta = {}, autor = null } = {},
) => {
  pathCache.reset();
  await durationCache.initialize();

  const usedPathIds = new Set();
  const directory = normalizePath(coursedirectory);

  if (!fs.existsSync(directory)) {
    const course = await Course.findOne({ where: { directory } });
    if (course) {
      await deleteCourse(course.id);
      console.log(`Deleted course: ${course.cleanedName}`);
    }
    return null;
  }

  const courseName = path.basename(directory);
  const courseSourceId = sourceIdOf(directory);

  // A busca pela identidade vem primeiro: se a pasta foi renomeada, o caminho
  // antigo não existe mais, mas o inode continua o mesmo.
  let course = courseSourceId
    ? await Course.findOne({
        where: { sourceId: courseSourceId, CourseFolderId: courseFolderId },
      })
    : null;

  if (!course) {
    course = await Course.findOne({ where: { directory } });
  }

  // Nome do curso: o "nome" do curso.yaml, ou o nome da pasta sem o número
  // do começo.
  const nomeDoCurso = meta.nome || cleanName(courseName);

  if (!course) {
    course = await Course.create({
      originalName: courseName,
      cleanedName: nomeDoCurso,
      description: meta.descricao || null,
      directory,
      duration: 0,
      sourceId: courseSourceId,
      CourseFolderId: courseFolderId,
    });
    console.log("new course created");
  } else {
    const mudancas = {};
    if (course.directory !== directory) mudancas.directory = directory;
    if (course.originalName !== courseName) {
      mudancas.originalName = courseName;
      mudancas.cleanedName = nomeDoCurso;
    }
    // O que está no curso.yaml vence o que foi editado no painel.
    if (meta.nome && course.cleanedName !== meta.nome) {
      mudancas.cleanedName = meta.nome;
    }
    if (meta.descricao && course.description !== meta.descricao) {
      mudancas.description = meta.descricao;
    }
    if (courseSourceId && course.sourceId !== courseSourceId) {
      mudancas.sourceId = courseSourceId;
    }
    if (Object.keys(mudancas).length > 0) {
      await course.update(mudancas);
      if (mudancas.originalName) {
        console.log(`Course renamed: ${course.cleanedName}`);
      }
    }
  }

  await aplicarCapa(course, meta.capa || null);
  await aplicarAutor(course, autor);

  const secoes = enumerarSecoes(directory);
  const currentSectionDirs = new Set(secoes.map((s) => s.rel));
  const dadosPorRel = new Map(secoes.map((s) => [s.rel, s]));

  // Identidade de cada pasta de seção presente no disco agora.
  const sectionDirBySourceId = new Map();
  for (const sectionDir of currentSectionDirs) {
    const sid = sourceIdOf(path.join(directory, sectionDir));
    if (sid) sectionDirBySourceId.set(sid, sectionDir);
  }

  const existingSections = await Section.findAll({
    where: { CourseId: course.id },
    include: [{ model: Lecture, as: "lectures" }],
  });

  // Uma seção renomeada tem nome novo e inode antigo. Reconciliar antes de
  // decidir o que apagar evita destruir o registro e o progresso junto.
  for (const section of existingSections) {
    const dirPorIdentidade = section.sourceId
      ? sectionDirBySourceId.get(section.sourceId)
      : null;

    if (dirPorIdentidade && dirPorIdentidade !== section.originalName) {
      const dados = dadosPorRel.get(dirPorIdentidade);
      await section.update({
        originalName: dirPorIdentidade,
        cleanedName: dados?.cleanedName ?? cleanName(dirPorIdentidade),
        order: dados?.order ?? 0,
        groupName: dados?.groupName ?? null,
        groupOrder: dados?.groupOrder ?? 0,
      });
      console.log(`Section renamed: ${section.cleanedName}`);
    } else if (currentSectionDirs.has(section.originalName)) {
      // O nome bate mas a identidade não: registro anterior à coluna, ou
      // inode trocado por restauração de backup ou disco novo. Readota o
      // inode atual, senão a próxima renomeação passaria despercebida.
      const sid = sourceIdOf(path.join(directory, section.originalName));
      if (sid && section.sourceId !== sid) await section.update({ sourceId: sid });
    }
  }

  for (const section of existingSections) {
    const sectionPath = path.join(directory, section.originalName);
    if (!currentSectionDirs.has(section.originalName)) {
      const pathIdsToDelete = await collectPathIdsForSection(section.id);

      await section.destroy();
      console.log(`Deleted section: ${section.cleanedName}`);

      for (const pathId of pathIdsToDelete) {
        usedPathIds.add(pathId);
      }

      continue;
    }

    const files = arquivosDaPasta(sectionPath);
    const fileGroups = groupFiles(files);
    const validLectureFiles = new Set(
      Array.from(fileGroups.values())
        .filter((group) => group.main)
        .map((group) => group.main),
    );

    // Mesmo tratamento das seções: o arquivo renomeado mantém o inode, então
    // a aula é reconhecida e atualizada em vez de apagada e recriada.
    const orderByMainFile = new Map();
    for (const [order, group] of fileGroups) {
      if (group.main) orderByMainFile.set(group.main, order);
    }

    const mainFileBySourceId = new Map();
    for (const mainFile of validLectureFiles) {
      const sid = sourceIdOf(path.join(sectionPath, mainFile));
      if (sid) mainFileBySourceId.set(sid, mainFile);
    }

    for (const lecture of section.lectures) {
      const nomeAtual = path.basename(lecture.path || "");

      const arquivoPorIdentidade = lecture.sourceId
        ? mainFileBySourceId.get(lecture.sourceId)
        : null;

      if (!arquivoPorIdentidade && validLectureFiles.has(nomeAtual)) {
        // Mesma readoção feita nas seções.
        const sid = sourceIdOf(path.join(sectionPath, nomeAtual));
        if (sid && lecture.sourceId !== sid) await lecture.update({ sourceId: sid });
      }

      if (arquivoPorIdentidade && arquivoPorIdentidade !== nomeAtual) {
        await lecture.update({
          originalName: arquivoPorIdentidade,
          cleanedName: cleanName(arquivoPorIdentidade),
          order: orderByMainFile.get(arquivoPorIdentidade) ?? lecture.order,
          path: path.join(sectionPath, arquivoPorIdentidade),
        });
        console.log(`Lecture renamed: ${lecture.cleanedName}`);
      }
    }

    for (const lecture of section.lectures) {
      const lectureName = path.basename(lecture.path || "");
      if (!validLectureFiles.has(lectureName)) {
        const pathIdsToDelete = collectPathIdsForLecture(lecture);

        await lecture.destroy();
        console.log(`Deleted lecture: ${lecture.cleanedName}`);

        for (const pathId of pathIdsToDelete) {
          usedPathIds.add(pathId);
        }
      }
    }

    await updateSectionDuration(section.id);
  }

  const videoFilesToProcess = [];
  const lecturesToCreate = [];
  const lectureUpdates = [];

  for (const sectionDir of currentSectionDirs) {
    const sectionPath = path.join(directory, sectionDir);
    let section = await Section.findOne({
      where: {
        CourseId: course.id,
        originalName: sectionDir,
      },
    });

    if (!section) {
      const dados = dadosPorRel.get(sectionDir);
      section = await Section.create({
        originalName: sectionDir,
        cleanedName: dados?.cleanedName ?? cleanName(sectionDir),
        order: dados?.order ?? 0,
        groupName: dados?.groupName ?? null,
        groupOrder: dados?.groupOrder ?? 0,
        CourseId: course.id,
        duration: 0,
        sourceId: sourceIdOf(sectionPath),
      });
    }

    const files = arquivosDaPasta(sectionPath);
    const fileGroups = groupFiles(files);

    for (const [base, group] of fileGroups) {
      if (
        !group.main ||
        (group.subtitles.length > 0 && !VIDEO_EXT.has(path.extname(group.main)))
      ) {
        continue;
      }

      const mainFile = group.main;
      const ext = path.extname(mainFile).toLowerCase();
      const isVideo = VIDEO_EXT.has(ext);
      const lectureType = isVideo
        ? "video"
        : path.extname(mainFile).replace(".", "");
      const filePath = path.join(sectionPath, mainFile);

      const lectureSourceId = sourceIdOf(filePath);

      let lecture = lectureSourceId
        ? await Lecture.findOne({
            where: { SectionId: section.id, sourceId: lectureSourceId },
          })
        : null;

      if (!lecture) {
        lecture = await Lecture.findOne({
          where: { SectionId: section.id, originalName: mainFile },
        });
      }

      const contentPromises = group.contents.map(async (f) => {
        const contentPath = path.join(sectionPath, f);
        const contentPathId = await pathCache.getPathId(contentPath);
        return {
          type: path.extname(f).replace(".", ""),
          pathId: contentPathId,
          originalName: f,
          cleanedName: cleanName(f),
        };
      });

      const languageMap = {
        afrikaans: "af",
        albanian: "sq",
        amharic: "am",
        arabic: "ar",
        armenian: "hy",
        assamese: "as",
        azerbaijani: "az",
        bambara: "bm",
        basque: "eu",
        belarusian: "be",
        bengali: "bn",
        bosnian: "bs",
        bulgarian: "bg",
        burmese: "my",
        catalan: "ca",
        cebuano: "ceb",
        chichewa: "ny",
        chinese: "zh",
        corsican: "co",
        croatian: "hr",
        czech: "cs",
        danish: "da",
        dhivehi: "dv",
        dutch: "nl",
        english: "en",
        esperanto: "eo",
        estonian: "et",
        ewe: "ee",
        filipino: "fil",
        finnish: "fi",
        french: "fr",
        frisian: "fy",
        galician: "gl",
        georgian: "ka",
        german: "de",
        greek: "el",
        gujarati: "gu",
        "haitian creole": "ht",
        hausa: "ha",
        hawaiian: "haw",
        hebrew: "he",
        hindi: "hi",
        hmong: "hmn",
        hungarian: "hu",
        icelandic: "is",
        igbo: "ig",
        indonesian: "id",
        irish: "ga",
        italian: "it",
        japanese: "ja",
        javanese: "jv",
        kannada: "kn",
        kazakh: "kk",
        khmer: "km",
        kinyarwanda: "rw",
        korean: "ko",
        krio: "kri",
        kurdish: "ku",
        kyrgyz: "ky",
        lao: "lo",
        latin: "la",
        latvian: "lv",
        lithuanian: "lt",
        luxembourgish: "lb",
        macedonian: "mk",
        malagasy: "mg",
        malay: "ms",
        malayalam: "ml",
        maltese: "mt",
        maori: "mi",
        marathi: "mr",
        mongolian: "mn",
        nepali: "ne",
        norwegian: "no",
        odia: "or",
        oriya: "or",
        pashto: "ps",
        persian: "fa",
        polish: "pl",
        portuguese: "pt",
        punjabi: "pa",
        romanian: "ro",
        russian: "ru",
        samoan: "sm",
        "scottish gaelic": "gd",
        serbian: "sr",
        sesotho: "st",
        shona: "sn",
        sindhi: "sd",
        sinhala: "si",
        slovak: "sk",
        slovenian: "sl",
        somali: "so",
        spanish: "es",
        sundanese: "su",
        swahili: "sw",
        swedish: "sv",
        tagalog: "tl",
        tajik: "tg",
        tamil: "ta",
        telugu: "te",
        thai: "th",
        turkish: "tr",
        ukrainian: "uk",
        urdu: "ur",
        uyghur: "ug",
        uzbek: "uz",
        vietnamese: "vi",
        welsh: "cy",
        xhosa: "xh",
        yiddish: "yi",
        yoruba: "yo",
        zulu: "zu",
        "simplified chinese": "zh",
      };

      const subtitles = await Promise.all(
        group.subtitles.map(async (f) => {
          const subtitlePath = path.join(sectionPath, f);
          const subtitlePathId = await pathCache.getPathId(subtitlePath);

          const langMatch = f.match(
            /(?:[\s_\-]+)([A-Za-z\s]+)(?=\.[a-z]{3}$)/i,
          );
          let detectedLang = "en";

          if (langMatch) {
            const rawLang = langMatch[1]
              .toLowerCase()
              .replace(/\s+/g, " ")
              .trim();

            if (languageMap[rawLang]) {
              detectedLang = languageMap[rawLang];
            } else if (/^[a-z]{2}$/.test(rawLang)) {
              detectedLang = rawLang;
            } else {
              const matchedKey = Object.keys(languageMap).find((key) =>
                rawLang.includes(key),
              );
              detectedLang = matchedKey ? languageMap[matchedKey] : "en";
            }
          }

          return {
            language: detectedLang,
            pathId: subtitlePathId,
            type: path.extname(f).replace(".", ""),
            originalName: f,
            cleanedName: cleanName(f),
          };
        }),
      );
      const content = await Promise.all(contentPromises);
      if (isVideo) {
        videoFilesToProcess.push({
          sectionId: section.id,
          sectionPath,
          filePath,
          mainFile,
          base,
          lectureType,
          content,
          subtitles,
          lecture,
          sourceId: lectureSourceId,
        });
      } else {
        if (!lecture) {
          lecturesToCreate.push({
            originalName: mainFile,
            cleanedName: cleanName(mainFile),
            order: base,
            type: lectureType,
            path: filePath,
            content: content,
            subtitles: subtitles,
            SectionId: section.id,
            duration: 0,
            sourceId: lectureSourceId,
          });
        } else {
          lectureUpdates.push({
            id: lecture.id,
            order: base,
            duration: 0,
            path: filePath,
            content: content,
            subtitles: subtitles,
          });
        }
      }
    }

    const dados = dadosPorRel.get(sectionDir);
    const mudancasSecao = {};
    if (dados) {
      if (section.order !== dados.order) mudancasSecao.order = dados.order;
      if (section.groupName !== dados.groupName)
        mudancasSecao.groupName = dados.groupName;
      if (section.groupOrder !== dados.groupOrder)
        mudancasSecao.groupOrder = dados.groupOrder;
      if (section.cleanedName !== dados.cleanedName)
        mudancasSecao.cleanedName = dados.cleanedName;
    }
    if (Object.keys(mudancasSecao).length > 0) {
      await section.update(mudancasSecao);
    }
  }

  if (videoFilesToProcess.length > 0) {
    const videoFilePaths = videoFilesToProcess.map((v) => v.filePath);
    const durationResults = await getVideoDurations(videoFilePaths);

    for (const videoInfo of videoFilesToProcess) {
      const {
        sectionId,
        filePath,
        mainFile,
        base,
        lectureType,
        content,
        subtitles,
        lecture,
        sourceId,
      } = videoInfo;
      const duration = durationResults[filePath] || 0;

      if (!lecture) {
        lecturesToCreate.push({
          originalName: mainFile,
          cleanedName: cleanName(mainFile),
          order: base,
          type: lectureType,
          path: filePath,
          content: content,
          subtitles: subtitles,
          SectionId: sectionId,
          duration,
          sourceId,
        });
      } else {
        lectureUpdates.push({
          id: lecture.id,
          order: base,
          duration,
          path: filePath,
          content: content,
          subtitles: subtitles,
        });
      }
    }
  }

  if (lecturesToCreate.length > 0) {
    await Lecture.bulkCreate(lecturesToCreate);
  }

  if (lectureUpdates.length > 0) {
    for (const update of lectureUpdates) {
      await Lecture.update(
        {
          order: update.order,
          duration: update.duration,
          path: update.path,
          content: update.content,
          subtitles: update.subtitles,
        },
        { where: { id: update.id } },
      );
    }
  }

  const pathEntries = pathCache.getAllEntries();

  if (pathEntries.length > 0) {
    const existingPaths = await PathFile.findAll({
      where: {
        path: pathEntries.map((entry) => entry.path),
      },
      attributes: ["path"],
    });

    const existingPathSet = new Set(existingPaths.map((p) => p.path));

    const newPathEntries = pathEntries.filter(
      (entry) => !existingPathSet.has(entry.path),
    );

    if (newPathEntries.length > 0) {
      await PathFile.bulkCreate(newPathEntries);
    }
  }

  if (usedPathIds.size > 0) {
    await PathFile.destroy({
      where: {
        id: Array.from(usedPathIds),
      },
    });
  }

  const sections = await Section.findAll({
    where: { CourseId: course.id },
  });

  for (const section of sections) {
    await updateSectionDuration(section.id);
  }

  await updateCourseDuration(course.id);

  return course;
};

// Varre uma pasta de cursos cadastrada. É curso toda pasta com uma _curso
// dentro, em qualquer nível. Curso que estava no banco e não foi encontrado
// (perdeu a _curso, foi apagado ou movido para fora) sai do banco.
//
// Se a pasta cadastrada não puder ser lida (disco não montado, por exemplo),
// nada é apagado: sem isso um disco fora do ar apagaria a biblioteca inteira.
const sincronizarPastaDeCursos = async (folder) => {
  const raiz = normalizePath(folder.directory);
  try {
    if (!fs.statSync(raiz).isDirectory()) throw new Error("não é pasta");
    fs.readdirSync(raiz);
  } catch (error) {
    console.error(`Pasta de cursos indisponível, nada alterado: ${raiz}`);
    return;
  }

  const encontrados = descobrirCursos(raiz);
  const idsVistos = new Set();

  for (const { dir, autorHerdado } of encontrados) {
    const meta = lerCurso(dir);
    const autor = autorDoCurso(meta, autorHerdado);
    const course = await syncCourseDirectory(normalizePath(dir), folder.id, {
      meta,
      autor,
    });
    if (course) idsVistos.add(course.id);
  }

  const doBanco = await Course.findAll({
    where: { CourseFolderId: folder.id },
    attributes: ["id", "cleanedName"],
  });
  for (const course of doBanco) {
    if (!idsVistos.has(course.id)) {
      await deleteCourse(course.id);
      console.log(`Course removed (sem _curso): ${course.cleanedName}`);
    }
  }
};
const collectPathIdsForCourse = async (courseId) => {
  const sections = await Section.findAll({
    where: { CourseId: courseId },
    include: [
      {
        model: Lecture,
        as: "lectures",
      },
    ],
  });

  const pathIds = new Set();

  for (const section of sections) {
    if (section.lectures) {
      for (const lecture of section.lectures) {
        if (lecture.content && Array.isArray(lecture.content)) {
          lecture.content.forEach((item) => {
            if (item.pathId) pathIds.add(item.pathId);
          });
        }

        if (lecture.subtitles && Array.isArray(lecture.subtitles)) {
          lecture.subtitles.forEach((item) => {
            if (item.pathId) pathIds.add(item.pathId);
          });
        }

        if (lecture.pathId) pathIds.add(lecture.pathId);
      }
    }
  }

  return Array.from(pathIds);
};
const deleteCourse = async (courseId) => {
  const pathIdsToDelete = await collectPathIdsForCourse(courseId);

  const course = await Course.findByPk(courseId);
  if (course) {
    await course.destroy();
  }

  if (pathIdsToDelete.length > 0) {
    await PathFile.destroy({
      where: {
        id: pathIdsToDelete,
      },
    });
  }

  return {
    courseDeleted: course ? true : false,
    pathFilesDeleted: pathIdsToDelete.length,
  };
};
const register = async (req, res) => {
  try {
    const user = await User.create({
      username: req.body.username,
      password: req.body.password,
      role: "admin",
    });

    const folders = await Promise.all(
      req.body.folders.map(async (folder) => {
        const stats = await fsp.stat(folder);
        return {
          directory: normalizePath(folder),
          lastModified: stats.mtime,
          lastChecked: new Date(),
        };
      }),
    );

    const coursefolder = await CourseFolder.bulkCreate(folders, {
      returning: true,
    });

    for (const folder of coursefolder) {
      await sincronizarPastaDeCursos(folder);
    }
    await removerAutoresSemCurso();

    const server = await Server.findAll();
    await server[0].update({ isFirstStartUp: false });

    req.login(user, (err) => {
      if (err) return res.status(500).json({ error: "Login failed" });
      res.json({ message: "Registration successful", user });
    });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: error });
  }
};

const scan = async (req, res) => {
  try {
    const coursefolder = await CourseFolder.findAll();

    for (const folder of coursefolder) {
      await sincronizarPastaDeCursos(folder);
    }
    await removerAutoresSemCurso();
  } catch (error) {
    console.error(error);
    return res.status(500).send("Error updating the course");
  }
  res.status(201).send("successfully updated the course");
};
const addCourseFolder = async (req, res) => {
  try {
    const folders = await Promise.all(
      req.body.folders.map(async (folder) => {
        const stats = await fsp.stat(folder);
        return {
          directory: normalizePath(folder),
          lastModified: stats.mtime,
          lastChecked: new Date(),
        };
      }),
    );

    const coursefolder = await CourseFolder.bulkCreate(folders);
    res.status(201).send("folder successfully ceated");
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal Server Error");
  }
};
const deleteFolder = async (req, res) => {
  try {
    const { folderId } = req.body;
    const coursefolder = await CourseFolder.findByPk(folderId);

    if (coursefolder) {
      const courses = await Course.findAll({
        where: { CourseFolderId: folderId },
      });

      const deletionResults = [];
      for (const course of courses) {
        const result = await deleteCourse(course.id);
        deletionResults.push(result);
      }

      await coursefolder.destroy();

      res.status(200).json({
        message: "Successfully removed folder and associated courses",
        folder: coursefolder,
        coursesRemoved: deletionResults,
      });
    } else {
      res.status(404).json({ message: "Folder not found" });
    }
  } catch (error) {
    console.error(error);
    res.status(500).send("Error removing folder");
  }
};
export { register, scan, addCourseFolder, deleteFolder };
