import { Router } from "express";
import {
  isAdminOrFirstStartUp,
  isAdmin,
  isAuthenticated,
} from "../middleware/owner.js";
import { upload } from "../utils/imageStorage.js";
import {
  uploadImageCourse,
  scan,
  register,
  createCategory,
  createUser,
  getAdminData,
  addCourseFolder,
  deleteFolder,
  updateUser,
  promoteUser,
  removeUser,
  updateCategory,
  deleteCategory,
} from "../controllers/index.js";
const router = Router();

router.post("/register", isAdminOrFirstStartUp, register);

router.post("/scan", isAdmin, scan);
router.post("/add-user", isAdmin, createUser);
router.get("/admin", isAdmin, getAdminData);
router.post("/category", isAdmin, createCategory);
router.post("/form/course", isAdmin, upload.none(), uploadImageCourse);

router.post("/folders", isAdmin, addCourseFolder);
router.post("/folderdelete", isAdmin, deleteFolder);
router.post("/update-user", isAdmin, updateUser);
router.post("/promote-user", isAdmin, promoteUser);
router.post("/remove-user", isAdmin, removeUser);
router.post("/update-category", isAdmin, updateCategory);
router.post("/delete-category", isAdmin, deleteCategory);

export default router;
