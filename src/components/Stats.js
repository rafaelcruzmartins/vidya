import React from "react";
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from "chart.js";
import { Doughnut } from "react-chartjs-2";

ChartJS.register(ArcElement, Legend);

const Stats = ({ watchtimeData }) => {
  const timeArray = watchtimeData?.map((item) => item.watchtime);
  const data = {
    datasets: [
      {
        data: timeArray,
        backgroundColor: [
          "#8467ad",
          "#c0604f",
          "#4f7fb8",
          "#3f9a66",
          "#b57628",
          "#9a8a2e",
        ],

        cutout: "87%",
        borderWidth: 0,
      },
    ],
  };
  return <Doughnut data={data} />;
};

export default Stats;
