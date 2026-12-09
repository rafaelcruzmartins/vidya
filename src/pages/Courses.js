import { useState, useEffect, useCallback } from "react";
import Cards from "../components/Cards/Cards";
import Loader from "../components/Loader/Loader";
import axios from "../api/axiosInstance";
import PreNav from "../components/Navbar/PreNav";
import { motion } from "framer-motion";

// "Explorar cursos": o catálogo inteiro, com o botão de inscrição em cada curso.
const Courses = () => {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const fetchCourses = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await axios.get("/api/course/", {
        withCredentials: true,
      });
      setCourses(data);
      setLoading(false);
    } catch (error) {
      console.error("Failed to fetch courses:", error);
      setError("Não foi possível carregar os cursos.");
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCourses();
  }, [fetchCourses]);
  return (
    <>
      <PreNav name="Explorar cursos" />

      {loading && <Loader />}

      {error && <div className="error-message">{error}</div>}

      {!loading && !error && courses.length === 0 && (
        <div className="empty-state">Nenhum curso encontrado na biblioteca.</div>
      )}

      {!loading && courses.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.28, ease: [0.22, 0.61, 0.36, 1] }}
          className="course-grid"
        >
          {courses.map((item, index) => (
            <Cards key={item.id} index={index} course={item} showEnroll />
          ))}
        </motion.div>
      )}
    </>
  );
};

export default Courses;
