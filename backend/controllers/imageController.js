import { Course } from "../models/index.js";

// Capa e autor do curso vêm da pasta _curso (e da _autor) na biblioteca, não do
// painel. Pelo painel continuam editáveis o título, a categoria e a descrição
// (o que estiver no curso.yaml volta a valer na próxima varredura).
const uploadImageCourse = async (req, res) => {
  try {
    const { CourseId, CourseName, CategoryId, description } = req.body;
    const course = await Course.findByPk(CourseId);
    if (!course) return res.status(404).json({ error: "Course not found" });

    await course.update({
      cleanedName: CourseName,
      CategoryId: CategoryId || null,
      description,
    });

    res.status(201).json({ message: "Updated Successfully" });
  } catch (error) {
    console.error("Upload error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

export { uploadImageCourse };
