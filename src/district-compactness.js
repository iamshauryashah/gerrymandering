// Estimate the outline length from grid crossings in four directions (Crofton).
// Using the map's grid includes holes and islands and omits internal precinct borders.
const DIAGONAL_WEIGHT = Math.SQRT1_2;

export function measureDistrictShapes(state) {
  const { cols, rows, owner } = state.grid;
  const assignments = state.precincts.map(precinct => state.assignments[precinct.id] ?? 0);
  const shapes = Array.from({ length: state.districtCount + 1 }, (_, number) => ({
    number, cells: 0, crossings: 0, spans: [], left: cols, right: 0, top: rows, bottom: 0,
  }));
  const districts = Int16Array.from(owner, index => assignments[index] ?? 0);
  const at = (x, y) => x >= 0 && x < cols && y >= 0 && y < rows ? districts[y * cols + x] : 0;

  function cross(from, to, weight) {
    if (from === to) return;
    if (from) shapes[from].crossings += weight;
    if (to) shapes[to].crossings += weight;
  }

  // Pad by a cell to include boundaries that touch the edge of the grid.
  for (let y = -1; y < rows; y += 1) {
    let start = 0;
    for (let x = -1; x <= cols; x += 1) {
      const district = at(x, y);
      const next = at(x + 1, y);
      cross(district, next, 1);
      cross(district, at(x, y + 1), 1);
      cross(district, at(x + 1, y + 1), DIAGONAL_WEIGHT);
      cross(district, at(x - 1, y + 1), DIAGONAL_WEIGHT);

      if (district === next) continue;
      if (district) {
        const shape = shapes[district];
        shape.cells += x + 1 - start;
        shape.spans.push([start, y, x + 1 - start]);
        shape.left = Math.min(shape.left, start);
        shape.right = Math.max(shape.right, x + 1);
        shape.top = Math.min(shape.top, y);
        shape.bottom = Math.max(shape.bottom, y + 1);
      }
      start = x + 1;
    }
  }

  return shapes.filter(shape => shape.cells > 0).map(shape => {
    // Area is measured in square cells and perimeter in cell lengths.
    const perimeter = Math.PI / 8 * shape.crossings;
    const score = Math.min(100, 100 * 4 * Math.PI * shape.cells / perimeter ** 2);
    return { ...shape, score };
  }).sort((a, b) => a.score - b.score || a.number - b.number);
}
