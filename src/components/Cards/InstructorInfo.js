import { useNavigate } from "react-router-dom";
import { useState } from "react";
import axios from "../../api/axiosInstance";
import { DotsVerticalRounded } from "../../assets";
import Toast from "../Toast/Toast";

const InstructorInfo = ({
  data,
  setInstructors,
  isAdmin,
  setToastMessage,
  setToastType,
  setShowToast,
  toastMessage,
  toastType,
  showToast,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [instructorName, setInstructorName] = useState(data.name);

  const navigate = useNavigate();
  const cursos = data.courses || [];
  const totalCursos = cursos.length;
  const VISIVEIS = 4;

  const handleInstructor = () => {
    navigate(`/instructor/${data.id}`);
  };

  const formatTime = (duration) => {
    if (duration < 60) {
      return `${duration} segundos`;
    } else if (duration < 3600) {
      const minutes = (duration / 60).toFixed(1);
      return `${minutes.replace(".", ",")} minutos`;
    } else if (duration < 86400) {
      const hours = (duration / 3600).toFixed(1);
      return `${hours.replace(".", ",")} horas`;
    } else {
      const days = (duration / 86400).toFixed(1);
      return `${days.replace(".", ",")} dias`;
    }
  };

  const updateInstructorBackend = async (instructor) => {
    try {
      const response = await axios.post(
        "/api/admin/update-instructor",
        instructor,
        {
          withCredentials: true,
        }
      );
      return response;
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const deleteInstructorBackend = async (id) => {
    try {
      const response = await axios.post(
        "/api/admin/delete-instructor",
        { instructorId: id },
        {
          withCredentials: true,
        }
      );
      return response;
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const handleUpdateInstructor = async () => {
    setShowToast(false);
    if (instructorName.trim()) {
      try {
        const updatedInstructor = {
          name: instructorName.trim(),
          instructorId: data.id,
        };

        setToastType("warning");
        setToastMessage("Atualizando instrutor");
        setShowToast(true);

        const instructor = await updateInstructorBackend(updatedInstructor);

        setToastType("success");
        setToastMessage("Instrutor atualizado com sucesso");
        setShowToast(true);
        setIsModalOpen(false);
        setInstructors(instructor.data);
      } catch (error) {
        setToastType("error");
        setToastMessage("Não foi possível atualizar o instrutor");
        setShowToast(true);
      }
    } else {
      setToastType("error");
      setToastMessage("Name can't be empty when updating instructor");
      setShowToast(true);
    }
  };

  const handleDeleteInstructor = async () => {
    setShowToast(false);
    try {
      setToastType("warning");
      setToastMessage("Excluindo instrutor");
      setShowToast(true);

      const instructor = await deleteInstructorBackend(data.id);

      setToastType("success");
      setToastMessage("Instrutor excluído com sucesso");
      setShowToast(true);
      setIsDeleteModalOpen(false);
      setInstructors(instructor.data);
    } catch (error) {
      setToastType("error");
      setToastMessage("Não foi possível excluir o instrutor");
      setShowToast(true);
    }
  };

  return (
    <>
      {showToast && (
        <Toast
          message={toastMessage}
          type={toastType}
          duration={3000}
          onClose={() => setShowToast(false)}
        />
      )}

      <div className="author-card" onClick={handleInstructor}>
        <div className="author-card-name" title={data.name}>
          {data.name}
        </div>
        <div className="author-card-meta">
          {totalCursos} {totalCursos === 1 ? "curso" : "cursos"}
          {data.totalCourseDuration > 0 &&
            ` · ${formatTime(data.totalCourseDuration)} de conteúdo`}
        </div>
        {cursos.length > 0 && (
          <ul className="author-card-courses">
            {cursos.slice(0, VISIVEIS).map((curso) => (
              <li key={curso.id} title={curso.cleanedName}>
                {curso.cleanedName}
              </li>
            ))}
            {cursos.length > VISIVEIS && (
              <li className="author-card-more">
                e mais {cursos.length - VISIVEIS}
              </li>
            )}
          </ul>
        )}
      </div>

      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal small-medium-modal">
            <div className="add-user-modal">
              <div className="modal-heading">Atualizar instrutor</div>
              <input
                type="text"
                className="input"
                value={instructorName}
                onChange={(e) => setInstructorName(e.target.value)}
              />
              <div className="modal-buttons-group-user">
                <div
                  className="modal-buttons"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--on-accent)",
                    cursor: "pointer",
                  }}
                  onClick={handleUpdateInstructor}
                >
                  Salvar
                </div>
                <div
                  className="modal-buttons"
                  style={{
                    backgroundColor: "var(--danger)",
                    color: "var(--on-accent)",
                    cursor: "pointer",
                  }}
                  onClick={() => {
                    setIsModalOpen(false);
                    setIsDeleteModalOpen(true);
                  }}
                >
                  Excluir
                </div>
                <div
                  className="modal-buttons"
                  style={{ color: "var(--text-muted)", cursor: "pointer" }}
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancelar
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isDeleteModalOpen && (
        <div className="modal-overlay">
          <div className="modal small-medium-modal">
            <div className="add-user-modal">
              <div className="modal-heading">Confirmar exclusão</div>
              <p className="confirmation-dialog-small">
                Excluir "{data.name}"?
              </p>
              <div className="modal-buttons-group-user">
                <div
                  className="modal-buttons"
                  style={{
                    backgroundColor: "var(--danger)",
                    color: "var(--on-accent)",
                    cursor: "pointer",
                  }}
                  onClick={handleDeleteInstructor}
                >
                  Sim
                </div>
                <div
                  className="modal-buttons"
                  style={{ color: "var(--text-muted)", cursor: "pointer" }}
                  onClick={() => setIsDeleteModalOpen(false)}
                >
                  Não
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default InstructorInfo;
