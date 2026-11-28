import React from 'react';
import ReactStars from 'react-stars';

interface StarsProps {
  stars: number;
  size?: number;
  /** When known and zero, say so instead of drawing five empty stars (which read as a rating of 0). */
  reviews?: number;
}

const Stars: React.FC<StarsProps> = ({ stars, size = 20, reviews }) => {
  if (reviews === 0) return <span className="text-xs text-gray-500">No reviews yet</span>;
  return (
    <ReactStars
      count={5}
      size={size}
      value={stars}
      color2={'#ffa500'}
      edit={false}
    />
  );
}

export default Stars;