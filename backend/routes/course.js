import { Router } from "express";
import { isAuthenticated, verifyQueryToken } from "../middleware/owner.js";
import { getHiddenCourseIds } from "../utils/hiddenCourses.js";
import { resumirCursos } from "../utils/resumoCursos.js";
import {
  Category,
  Course,
  Lecture,
  LectureProgress,
  Section,
  TrackingSystem,
  Instructor,
  PathFile,
  User,
  TagsAndBookmark,
  CourseProgress,
  Enrollment,
} from "../models/index.js";
import fs, { promises as fsp } from "fs";
import path from "path";
const router = Router();

// Tipo enviado no streaming de aula em áudio; vídeo continua video/mp4.
const MEDIA_MIME = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".opus": "audio/ogg",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
};

// Formatos que o navegador exibe sozinho. O restante continua como download.
const INLINE_MIME = {
  ".pdf": "application/pdf",
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

// Nomes com acento quebram o filename simples, que só aceita ASCII. O
// filename* leva a versão UTF-8 e o filename fica como reserva.
const contentDisposition = (fileName, inline) => {
  const type = inline ? "inline" : "attachment";
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(
    fileName,
  )}`;
};
const convertSRTToWebVTT = (srtContent) => {
  return [
    "WEBVTT\n",
    ...srtContent
      .trim()
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .map((cue) => {
        const lines = cue.split("\n").filter((l) => l.trim());
        if (lines.length < 3) return null;
        const timecode = lines[1]
          .replace(/,/g, ".")
          .replace(/(\d+:\d+:\d+).(\d+)/g, "$1.$2")
          .replace(/ /g, "");
        return `${timecode}\n${lines.slice(2).join("\n")}`;
      })
      .filter(Boolean),
  ].join("\n\n");
};

// Catálogo para "Explorar cursos": todos os cursos (menos os ocultos pela
// conta), em ordem alfabética, cada um dizendo se a pessoa está inscrita.
router.get("/", isAuthenticated, async (req, res) => {
  try {
    const ocultos = await getHiddenCourseIds(req.user?.id);
    const todos = await Course.findAll({
      attributes: ["id", "cleanedName"],
      order: [["cleanedName", "ASC"]],
    });
    const visiveis = todos.filter((c) => !ocultos.has(c.id));
    res.status(200).json(await resumirCursos(visiveis, req.user.id));
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal Server Error");
  }
});

// Inscrever-se ou sair do curso. Sair não apaga o progresso.
router.put("/enrollment", isAuthenticated, async (req, res) => {
  try {
    const { courseId, enrolled } = req.body;
    if (!courseId) return res.status(400).json({ error: "courseId é obrigatório" });
    const course = await Course.findByPk(courseId, { attributes: ["id"] });
    if (!course) return res.status(404).json({ error: "Course not found" });

    if (enrolled) {
      await Enrollment.findOrCreate({
        where: { UserId: req.user.id, CourseId: courseId },
      });
    } else {
      await Enrollment.destroy({
        where: { UserId: req.user.id, CourseId: courseId },
      });
    }
    res.json({ courseId, enrolled: Boolean(enrolled) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

router.post("/player", isAuthenticated, async (req, res) => {
  try {
    const { CourseId } = req.body;
    const UserId = req.user.id;
    const courseData = await Course.findByPk(CourseId, {
      include: [
        {
          model: Section,
          as: "sections",
          attributes: ["id", "cleanedName", "order", "duration", "groupName"],
          include: {
            model: Lecture,
            as: "lectures",
            attributes: [
              "id",
              "content",
              "type",
              "order",
              "cleanedName",
              "subtitles",
              "duration",
            ],
            include: {
              model: LectureProgress,
              as: "lectureprogresses",
              where: { UserId },
              attributes: ["hasCompleted", "progress"],
              required: false,
            },
          },
        },
        {
          model: CourseProgress,
          as: "courseprogresses",
          where: { UserId },
          required: false,
        },
      ],
      order: [
        [{ model: Section, as: "sections" }, "groupOrder", "ASC"],
        [{ model: Section, as: "sections" }, "order", "ASC"],
        // Desempate: um módulo com subpastas e arquivos soltos gera duas
        // entradas de mesma ordem. O caminho relativo põe o módulo antes
        // das suas subpastas, que é a leitura natural.
        [{ model: Section, as: "sections" }, "originalName", "ASC"],
        [
          { model: Section, as: "sections" },
          { model: Lecture, as: "lectures" },
          "order",
          "ASC",
        ],
      ],
      attributes: ["id", "cleanedName", "description"],
    });
    const deflang = { deflang: req.user.deflang };
    res.json([courseData, deflang]);
  } catch (error) {
    console.error(error);
  }
});
const getCourseData = async (CourseId, UserId) => {
  try {
    const [courseone, categories, instructor, inscricao] = await Promise.all([
      Course.findByPk(CourseId, {
        include: [
          {
            model: Section,
            as: "sections",
            attributes: ["id", "cleanedName", "order", "duration", "groupName"],
            include: {
              model: Lecture,
              as: "lectures",
              // content: os anexos, para o botão "Materiais" da página do curso.
              attributes: ["id", "type", "order", "cleanedName", "duration", "content"],
            },
          },
          { model: CourseProgress, as: "courseprogresses" },
          { model: Category, as: "category" },
          { model: Instructor, as: "instructors" },
        ],
        order: [
          [{ model: Section, as: "sections" }, "groupOrder", "ASC"],
          [{ model: Section, as: "sections" }, "order", "ASC"],
          // Desempate: um módulo com subpastas e arquivos soltos gera duas
          // entradas de mesma ordem. O caminho relativo põe o módulo antes
          // das suas subpastas, que é a leitura natural.
          [{ model: Section, as: "sections" }, "originalName", "ASC"],
          [
            { model: Section, as: "sections" },
            { model: Lecture, as: "lectures" },
            "order",
            "ASC",
          ],
        ],
        attributes: ["id", "cleanedName", "description", "photo", "duration"],
      }),
      Category.findAll(),
      Instructor.findAll(),
      Enrollment.findOne({ where: { CourseId, UserId } }),
    ]);

    return {
      course: courseone || {},
      categories: categories || [],
      instructors: instructor || [],
      enrolled: Boolean(inscricao),
    };
  } catch (error) {
    console.error(error);
    throw new Error("Failed to fetch course data");
  }
};

router.post("/individual", isAuthenticated, async (req, res) => {
  try {
    const { CourseId } = req.body;

    const courseData = await getCourseData(CourseId, req.user.id);
    res.json({ ...courseData, role: req.user.role });
  } catch (error) {
    console.error(error);
    res.status(500).send("Failed to fetch course data");
  }
});
router.post("/lectureprogress", isAuthenticated, async (req, res) => {
  const { lectureId, courseId } = req.body;
  const userId = req.user.id;
  try {
    const lectureprogress = await LectureProgress.findOne({
      where: { LectureId: lectureId, CourseId: courseId, UserId: userId },
    });
    res.json(lectureprogress);
  } catch (error) {
    console.error(error);
    res.status(404).send("progress not found");
  }
});
router.get(
  "/stream/:LectureId",
  verifyQueryToken,
  isAuthenticated,
  async (req, res) => {
    const { LectureId } = req.params;
    const lecture = await Lecture.findByPk(LectureId);
    const videoPath = lecture.path;

    if (!fs.existsSync(videoPath)) {
      return res.status(404).send("Video not found");
    }

    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const mediaType =
      MEDIA_MIME[path.extname(videoPath).toLowerCase()] || "video/mp4";

    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0]);
      const end = parts[1] ? parseInt(parts[1]) : fileSize - 1;

      const chunkSize = end - start + 1;

      const stream = fs.createReadStream(videoPath, { start, end });

      const headers = {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": mediaType,
      };

      res.writeHead(206, headers);

      stream.pipe(res);
    } else {
      const headers = {
        "Content-Length": fileSize,
        "Content-Type": mediaType,
      };

      res.writeHead(200, headers);

      fs.createReadStream(videoPath).pipe(res);
    }
  },
);
router.get(
  "/download/:LectureId",
  verifyQueryToken,
  isAuthenticated,
  async (req, res) => {
    try {
      const { LectureId } = req.params;
      const lecture = await Lecture.findByPk(LectureId);

      if (!lecture || !lecture.path) {
        return res.status(404).send("File not found");
      }
      const filePath = lecture.path;

      if (!fs.existsSync(filePath)) {
        return res.status(404).send("File not found");
      }

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const fileName = path.basename(filePath);
      const fileExtension = path.extname(filePath).toLowerCase();

      res.setHeader("Content-Length", fileSize);

      if (fileExtension === ".pdf") {
        res.setHeader("Content-Type", "application/pdf");
      } else {
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${fileName}"`,
        );
      }

      const fileStream = fs.createReadStream(filePath);
      fileStream.pipe(res);

      fileStream.on("error", (error) => {
        console.error("Error streaming file:", error);
        res.status(500).end();
      });
    } catch (error) {
      console.error("Error downloading file:", error);
      res.status(500).send("Internal server error");
    }
  },
);
router.get(
  "/content/:contentId",
  verifyQueryToken,
  isAuthenticated,
  async (req, res) => {
    try {
      const { contentId } = req.params;
      const content = await PathFile.findByPk(contentId);

      if (!content || !content.path) {
        return res.status(404).send("File not found");
      }
      const filePath = content.path;

      if (!fs.existsSync(filePath)) {
        return res.status(404).send("File not found");
      }

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const fileName = path.basename(filePath);

      // Servir tudo como octet-stream/attachment obriga o navegador a baixar,
      // mesmo um PDF que ele exibiria sozinho. Formatos visualizáveis vão com
      // o tipo real e disposição inline; ?download=1 força o download.
      const ext = path.extname(fileName).toLowerCase();
      const forceDownload = req.query.download === "1";
      const mimeType = INLINE_MIME[ext];
      const inline = Boolean(mimeType) && !forceDownload;

      res.setHeader("Content-Length", fileSize);
      res.setHeader("Content-Type", mimeType || "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        contentDisposition(fileName, inline),
      );

      const fileStream = fs.createReadStream(filePath);
      fileStream.pipe(res);

      fileStream.on("error", (error) => {
        console.error("Error streaming file:", error);
        res.status(500).end();
      });
    } catch (error) {
      console.error("Error downloading file:", error);
      res.status(500).send("Internal server error");
    }
  },
);
router.get("/subtitle/:subtitleId", async (req, res) => {
  try {
    const { subtitleId } = req.params;
    const subtitle = await PathFile.findByPk(subtitleId);

    if (!subtitle || !subtitle.path) {
      return res.status(404).send("File not found");
    }
    const filePath = subtitle.path;

    if (!fs.existsSync(filePath)) {
      return res.status(404).send("File not found");
    }

    const fileExtension = path.extname(filePath).toLowerCase();

    res.setHeader("Content-Type", "text/vtt");
    if (fileExtension === ".srt") {
      const srtContent = await fsp.readFile(filePath, "utf8");
      const webVTTContent = convertSRTToWebVTT(srtContent);
      res.send(webVTTContent);
    } else {
      res.sendFile(filePath, (err) => {
        if (err) {
          res.status(404).send("Subtitle not found");
        }
      });
    }
  } catch (error) {
    console.error("Error downloading file:", error);
    res.status(500).send("Internal server error");
  }
});
router.post(
  "/progress/lecturetogglecomplete",
  isAuthenticated,
  async (req, res) => {
    const { LectureId, CourseId } = req.body;
    try {
      await TrackingSystem.toggleLectureComplete(
        req.user.id,
        LectureId,
        CourseId,
      );
      res.status(201).send("Lecture Progress Updated");
    } catch (error) {
      console.error(error);
      res.status(500);
    }
  },
);
router.post(
  "/progress/lecturetogglenotcomplete",
  isAuthenticated,
  async (req, res) => {
    const { LectureId, CourseId } = req.body;
    try {
      await TrackingSystem.toggleLectureNotComplete(
        req.user.id,
        LectureId,
        CourseId,
      );
      res.status(201).send("Lecture Progress Updated");
    } catch (error) {
      console.error(error);
      res.status(500);
    }
  },
);
router.post("/progress/courseprogress", isAuthenticated, async (req, res) => {
  const { CourseId, progress, hasCompleted } = req.body;
  try {
    await TrackingSystem.updateCourseProgress(
      req.user.id,
      CourseId,
      progress,
      hasCompleted,
    );
    res.status(201).send("Course Progress Updated");
  } catch (error) {
    console.error(error);
    res.status(500);
  }
});
router.post("/pin", isAuthenticated, async (req, res) => {
  const { courseId } = req.body;
  const userId = req.user.id;
  try {
    await User.update({ featuredCourse: courseId }, { where: { id: userId } });
    res.status(200).send("course added to featured course");
  } catch (error) {
    console.error(error);
    res.status(500).send("internal server error");
  }
});
router.post("/progress/watchtime", isAuthenticated, async (req, res) => {
  const { seconds, lectureId, courseId, progress } = req.body;
  const userId = req.user.id;
  try {
    await TrackingSystem.updateWatchTime(
      userId,
      seconds,
      lectureId,
      progress,
      courseId,
    );
    res.status(201).send("Lecture Progress Updated");
  } catch (error) {
    console.error(error);
    res.status(500);
  }
});
router.post("/subtitle/preference", isAuthenticated, async (req, res) => {
  const userId = req.user.id;
  const { language } = req.body;
  try {
    const user = await User.findByPk(userId);
    await user.update({ deflang: language });
    res.status(204).send("Subtitle preference updated successfully");
  } catch (error) {
    console.error(error);
    res.status(500).send("internal server error");
  }
});

router.post("/tagsandbookmark", isAuthenticated, async (req, res) => {
  const UserId = req.user.id;
  const { lectureId, name, type, courseId, courseName } = req.body;

  try {
    await TagsAndBookmark.create({
      UserId,
      lectureId,
      name,
      type,
      courseId,
      courseName,
    });
    res.status(201).send("created successfully");
  } catch (error) {
    console.error(error);
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: `This lecture already has a "${req.body.type}" tag`,
      });
    }
    res.status(500).send("internal server error");
  }
});
export default router;
