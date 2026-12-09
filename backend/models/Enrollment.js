import sequelize from "../config/database.js";
import { DataTypes } from "sequelize";

// Inscrição de uma conta num curso. "Meus cursos" mostra só os cursos com
// inscrição; "Explorar cursos" mostra o catálogo inteiro. Sair do curso apaga a
// inscrição, mas não o progresso (LectureProgress e CourseProgress ficam), então
// quem se inscreve de novo volta de onde parou.
const Enrollment = sequelize.define(
  "Enrollment",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false,
    },
  },
  {
    indexes: [{ unique: true, fields: ["UserId", "CourseId"] }],
  },
);

export default Enrollment;
