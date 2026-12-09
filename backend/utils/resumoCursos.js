import {
  Course,
  CourseProgress,
  Enrollment,
  Instructor,
  Lecture,
  Section,
} from "../models/index.js";

export const getEnrolledCourseIds = async (userId) => {
  if (!userId) return new Set();
  const registros = await Enrollment.findAll({
    where: { UserId: userId },
    attributes: ["CourseId"],
  });
  return new Set(registros.map((r) => r.CourseId));
};

// O que o cartão do curso mostra: capa, nome, quantos módulos e aulas, autor,
// progresso de quem está vendo e se essa pessoa está inscrita.
export const resumirCursos = async (cursosOuIds, userId) => {
  const ids = cursosOuIds.map((c) => (typeof c === "string" ? c : c.id));
  if (!ids.length) return [];

  const [cursos, secoes, progressos, inscritos] = await Promise.all([
    Course.findAll({
      where: { id: ids },
      attributes: ["id", "cleanedName", "photo", "duration", "createdAt"],
      include: [
        {
          model: Instructor,
          as: "instructors",
          attributes: ["id", "name"],
          through: { attributes: [] },
        },
      ],
    }),
    Section.findAll({
      where: { CourseId: ids },
      attributes: ["id", "CourseId"],
      include: [{ model: Lecture, as: "lectures", attributes: ["id"] }],
    }),
    userId
      ? CourseProgress.findAll({
          where: { UserId: userId, CourseId: ids },
          attributes: ["CourseId", "progress"],
        })
      : [],
    getEnrolledCourseIds(userId),
  ]);

  const contagem = new Map();
  for (const secao of secoes) {
    const atual = contagem.get(secao.CourseId) || { modulos: 0, aulas: 0 };
    atual.modulos += 1;
    atual.aulas += secao.lectures?.length || 0;
    contagem.set(secao.CourseId, atual);
  }
  const progresso = new Map(progressos.map((p) => [p.CourseId, p.progress || 0]));
  const porId = new Map(cursos.map((c) => [c.id, c]));

  // Mantém a ordem pedida.
  return ids
    .map((id) => porId.get(id))
    .filter(Boolean)
    .map((curso) => {
      const n = contagem.get(curso.id) || { modulos: 0, aulas: 0 };
      return {
        id: curso.id,
        cleanedName: curso.cleanedName,
        photo: curso.photo,
        duration: curso.duration,
        createdAt: curso.createdAt,
        instructors: curso.instructors.map((i) => ({ id: i.id, name: i.name })),
        sectionCount: n.modulos,
        lectureCount: n.aulas,
        progress: progresso.get(curso.id) || 0,
        enrolled: inscritos.has(curso.id),
      };
    });
};
