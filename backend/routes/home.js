import { Router } from "express";
import { isAuthenticated } from "../middleware/owner.js";
import { getHiddenCourseIds } from "../utils/hiddenCourses.js";
import { resumirCursos } from "../utils/resumoCursos.js";
import {
  Course,
  CourseProgress,
  Enrollment,
  Lecture,
  TrackingSystem,
} from "../models/index.js";
const router = Router();
// "Meus cursos": só os cursos em que a conta se inscreveu, do mais recente para
// o mais antigo. Continuar assistindo e os números do topo também ficam só com
// eles.
const getUserData = async (userId) => {
  try {
    const ocultos = await getHiddenCourseIds(userId);
    const [inscricoes, lastWatched, watchTime, streak] = await Promise.all([
      Enrollment.findAll({
        where: { UserId: userId },
        attributes: ["CourseId"],
        order: [["createdAt", "DESC"]],
      }),
      CourseProgress.findAll({
        where: { UserId: userId, hasCompleted: false },
        include: [
          { model: Lecture, as: "lecture", attributes: ["cleanedName"] },
          { model: Course, as: "course", attributes: ["cleanedName", "id", "photo"] },
        ],
        order: [["updatedAt", "DESC"]],
      }),
      TrackingSystem.getCategoryWatchTime(userId),
      TrackingSystem.getWatchStreak(userId),
    ]);

    const inscritos = inscricoes
      .map((i) => i.CourseId)
      .filter((id) => !ocultos.has(id));
    const conjunto = new Set(inscritos);
    const meusCursos = await resumirCursos(inscritos, userId);

    return {
      continueWatching: (lastWatched || []).filter(
        (item) => item.course && conjunto.has(item.course.id),
      ),
      categoryWatchTime: watchTime || {},
      myCourses: meusCursos,
      stats: {
        courseCount: meusCursos.length,
        lectureCount: meusCursos.reduce((soma, c) => soma + c.lectureCount, 0),
        streak: streak || 0,
      },
    };
  } catch (error) {
    console.error("Error fetching home data:", error);
    throw new Error("Failed to fetch home data");
  }
};
router.get("/", isAuthenticated, async (req, res) => {
  try {
    const homeData = await getUserData(req.user.id);
    res.json(homeData);
  } catch (error) {
    // Sem esta resposta a requisição fica pendurada até o navegador desistir,
    // e a tela inicial nunca sai do carregando.
    console.error(error);
    res.status(500).json({ error: "Failed to fetch home data" });
  }
});

export default router;
