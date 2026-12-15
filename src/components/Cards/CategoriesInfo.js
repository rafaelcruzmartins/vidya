import { useNavigate } from "react-router-dom";
import { useState } from "react";
import axios from "../../api/axiosInstance";
import { DotsVerticalRounded } from "../../assets";

const CategoriesInfo = ({
  name,
  categoryId,
  setCategoriesList,
  setCategoryNeedsUpdate,
  categoryNeedsUpdate,
  setShowToast,
  setToastMessage,
  setToastType,
  isAdmin,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  const [categoryInput, setCategoryInput] = useState(name);
  const navigate = useNavigate();

  const handleCategory = (categoryId) => {
    navigate(`/category/${categoryId}`);
  };

  const updateCategoryBackend = async (category) => {
    try {
      const categories = await axios.post(
        "/api/admin/update-category",
        category,
        {
          withCredentials: true,
        }
      );
      return categories;
    } catch (error) {
      console.error(error);
    }
  };

  const deleteCategoryBackend = async (id) => {
    try {
      const response = await axios.post(
        "/api/admin/delete-category",
        { categoryId: id },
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

  const handleUpdateCategory = async () => {
    setShowToast(false);
    if (categoryInput.trim()) {
      const newCategory = {
        name: categoryInput.trim(),
        categoryId: categoryId,
      };
      setToastType("warning");
      setToastMessage("Atualizando categoria");
      setShowToast(true);
      const category = await updateCategoryBackend(newCategory);

      setToastType("success");
      setToastMessage("Categoria atualizada");
      setShowToast(true);
      setIsModalOpen(false);
      setCategoryNeedsUpdate(categoryNeedsUpdate + 1);
      setCategoriesList(category.data);
    } else {
      setToastType("error");
      setToastMessage("Name can't be empty when updating category");
      setShowToast(true);
    }
  };

  const handleDeleteCategory = async () => {
    setShowToast(false);
    try {
      setToastType("warning");
      setToastMessage("Excluindo categoria");
      setShowToast(true);

      const category = await deleteCategoryBackend(categoryId);

      setToastType("success");
      setToastMessage("Categoria excluída com sucesso");
      setShowToast(true);
      setIsDeleteModalOpen(false);
      setCategoryNeedsUpdate(categoryNeedsUpdate + 1);
      setCategoriesList(category.data);
    } catch (error) {
      setToastType("error");
      setToastMessage("Não foi possível excluir a categoria");
      setShowToast(true);
    }
  };

  return (
    <>
      <div onClick={() => handleCategory(categoryId)} className="categories">
        {name}
        {isAdmin && (
          <div
            className="edit-category"
            onClick={(e) => {
              e.stopPropagation();
              setIsModalOpen(true);
            }}
          >
            <DotsVerticalRounded />
          </div>
        )}
      </div>
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal small-medium-modal">
            <div className="add-user-modal">
              <div className="modal-heading">Atualizar categoria</div>
              <input
                type="text"
                className="input"
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value)}
              />
              <div className="modal-buttons-group-user">
                <div
                  className="modal-buttons"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--on-accent)",
                    cursor: "pointer",
                  }}
                  onClick={handleUpdateCategory}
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
                  style={{ color: "var(--text-muted)" }}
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
              <p>Excluir "{name}"?</p>
              <div className="modal-buttons-group-user">
                <div
                  className="modal-buttons"
                  style={{
                    backgroundColor: "var(--danger)",
                    color: "var(--on-accent)",
                    cursor: "pointer",
                  }}
                  onClick={handleDeleteCategory}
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

export default CategoriesInfo;
