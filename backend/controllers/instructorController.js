import { Course, Instructor } from "../models/index.js";
import { resumirCursos } from "../utils/resumoCursos.js";

// Autores vêm das pastas _autor e do curso.yaml; o painel só lê.
const getAllInstructor = async (req, res) => {
  try {
    const instructors = await Instructor.findAll({
      include: [
        {
          model: Course,
          as: "courses",
          attributes: ["id", "cleanedName", "duration"],
        },
      ],
      order: [
        ["name", "ASC"],
        [{ model: Course, as: "courses" }, "cleanedName", "ASC"],
      ],
      raw: false,
    });

    const instructorsWithDuration = instructors.map((instructor) => {
      const instructorData = instructor.toJSON();
      const totalDuration = instructorData.courses.reduce((total, course) => {
        return total + (course.duration || 0);
      }, 0);
      instructorData.totalCourseDuration = totalDuration;
      return instructorData;
    });

    res.status(200).json(instructorsWithDuration);
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal Server Error");
  }
};

const individualInstructor = async (req, res) => {
  const { InstructorId } = req.body;
  const role = req.user.role;
  try {
    const instructor = await Instructor.findByPk(InstructorId, {
      include: {
        model: Course,
        as: "courses",
        attributes: ["id", "photo", "cleanedName", "duration"],
      },
      attributes: ["name", "description", "id", "photo"],
    });

    if (!instructor) {
      return res.status(404).json({ message: "Instructor not found" });
    }

    const instructorData = instructor.toJSON();
    const totalDuration = instructorData.courses.reduce((total, course) => {
      return total + (course.duration || 0);
    }, 0);
    instructorData.totalCourseDuration = totalDuration;
    instructorData.courses = await resumirCursos(
      [...instructorData.courses].sort((a, b) =>
        a.cleanedName.localeCompare(b.cleanedName, "pt-BR", { numeric: true }),
      ),
      req.user?.id,
    );

    res.status(200).json({ ...instructorData, role });
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal server error");
  }
};

export { getAllInstructor, individualInstructor };
