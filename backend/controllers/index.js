import {
  register,
  scan,
  addCourseFolder,
  deleteFolder,
} from "./courseController.js";
import {
  createUser,
  getAdminData,
  updateUser,
  promoteUser,
  removeUser,
} from "./adminController.js";
import { uploadImageCourse } from "./imageController.js";
import {
  createCategory,
  allCategory,
  courseOfCategories,
  updateCategory,
  deleteCategory,
} from "./categoryController.js";
import {
  getAllInstructor,
  individualInstructor,
} from "./instructorController.js";
import { removeTag } from "./userController.js";

import getUserDashboardAnalytics from "./dashboardController.js";
import { doSearch } from "./searchController.js";

export {
  register,
  scan,
  createUser,
  getAdminData,
  uploadImageCourse,
  createCategory,
  allCategory,
  courseOfCategories,
  getAllInstructor,
  individualInstructor,
  addCourseFolder,
  getUserDashboardAnalytics,
  deleteFolder,
  updateUser,
  promoteUser,
  removeUser,
  removeTag,
  updateCategory,
  deleteCategory,
  doSearch,
};
