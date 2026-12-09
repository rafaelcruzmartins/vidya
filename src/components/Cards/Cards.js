import { useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "../../api/axiosInstance";
import { GraduationSolid, Play } from "../../assets";

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// Cartão de curso: capa, nome, módulos e aulas, autor. Em "Explorar cursos"
// também mostra o botão de inscrição; em "Meus cursos", o progresso.
const Cards = ({
  index = 0,
  course,
  showEnroll = false,
  showProgress = false,
  onEnrollChange,
}) => {
  const navigate = useNavigate();
  const [enrolled, setEnrolled] = useState(Boolean(course?.enrolled));
  const [saving, setSaving] = useState(false);

  if (!course) return null;
  const {
    id,
    cleanedName,
    photo,
    sectionCount = 0,
    lectureCount = 0,
    progress = 0,
    instructors = [],
  } = course;

  const abrirCurso = () => navigate(`/courses/${id}`);
  const assistir = (e) => {
    e.stopPropagation();
    navigate(`/course/play/${id}`);
  };
  const abrirAutor = (e, autorId) => {
    e.stopPropagation();
    navigate(`/instructor/${autorId}`);
  };
  const inscrever = async (e) => {
    e.stopPropagation();
    if (saving) return;
    setSaving(true);
    try {
      await axios.put(
        "/api/course/enrollment",
        { courseId: id, enrolled: true },
        { withCredentials: true },
      );
      setEnrolled(true);
      onEnrollChange?.(id, true);
    } catch (error) {
      console.error(error);
    }
    setSaving(false);
  };

  const pct = Math.min(100, Math.max(0, Math.round(progress)));
  const partes = [];
  if (sectionCount > 0) partes.push(plural(sectionCount, "Módulo", "Módulos"));
  if (lectureCount > 0) partes.push(plural(lectureCount, "Aula", "Aulas"));

  return (
    <div className="course-card" onClick={abrirCurso} style={{ "--i": index }}>
      <div className="course-card-cover">
        {photo ? (
          <img src={photo} alt="" loading="lazy" />
        ) : (
          <div className="course-card-cover-empty">
            <span>{cleanedName?.slice(0, 1)}</span>
          </div>
        )}
        <button className="course-card-play" onClick={assistir} title="Assistir">
          <Play />
        </button>
      </div>

      <div className="course-card-body">
        <div className="course-card-title" title={cleanedName}>
          {cleanedName}
        </div>
        {partes.length > 0 && (
          <div className="course-card-meta">{partes.join(" | ")}</div>
        )}
        {instructors.length > 0 && (
          <div className="course-card-author">
            <span className="course-card-author-icon">
              <GraduationSolid />
            </span>
            {instructors.map((autor, i) => (
              <span
                key={autor.id}
                className="course-card-author-name"
                onClick={(e) => abrirAutor(e, autor.id)}
              >
                {(i ? ", " : "") + autor.name}
              </span>
            ))}
          </div>
        )}

        {showProgress && (
          <div className="card-progress">
            <div className="card-progress-track">
              <div className="card-progress-fill" style={{ width: `${pct}%` }}></div>
            </div>
            <span className="card-progress-label">
              {pct > 0 ? `${pct}% concluído` : "Não iniciado"}
            </span>
          </div>
        )}

        {showEnroll &&
          (enrolled ? (
            <span className="course-card-enrolled">Inscrito</span>
          ) : (
            <button
              className="course-card-enroll"
              onClick={inscrever}
              disabled={saving}
            >
              Inscrever-se
            </button>
          ))}
      </div>
    </div>
  );
};

export default Cards;
