using System.Security.Claims;
using Expenses.Api.Data;
using Expenses.Api.Dtos;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Expenses.Api.Controllers;

[ApiController]
[Route("api/v1/activities")]
[Authorize]
public class ActivitiesController : ControllerBase
{
    private readonly AppDbContext _db;

    public ActivitiesController(AppDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<IActionResult> GetHistory(
        [FromQuery] string? type = null,
        [FromQuery] DateOnly? date = null,
        [FromQuery] string? search = null,
        [FromQuery] int limit = 20,
        [FromQuery] int offset = 0,
        CancellationToken cancellationToken = default)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized();
        }

        if (limit is < 1 or > 100 || offset < 0)
        {
            return BadRequest("Limit must be between 1 and 100 and offset must be non-negative.");
        }

        if (type is not (null or "all" or "expense" or "income"))
        {
            return BadRequest("Type must be all, expense or income.");
        }

        var query = type switch
        {
            "expense" => ExpenseItems(userId),
            "income" => IncomeItems(userId),
            _ => ExpenseItems(userId).Concat(IncomeItems(userId))
        };

        if (date.HasValue)
        {
            query = query.Where(x => x.Date == date.Value);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(x => x.Note != null &&
                EF.Functions.Collate(x.Note, "utf8mb4_0900_ai_ci").Contains(term));
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(x => x.Date)
            .ThenByDescending(x => x.CreatedAtUtc)
            .ThenBy(x => x.Type)
            .ThenBy(x => x.Id)
            .Skip(offset)
            .Take(limit)
            .ToListAsync(cancellationToken);

        return Ok(new { totalCount, pageCount = items.Count, items });
    }

    [HttpGet("latest")]
    public async Task<ActionResult<IEnumerable<ActivityItemDto>>> GetLatest(
        [FromQuery] int limit = 14,
        CancellationToken cancellationToken = default)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized();
        }

        if (limit <= 0 || limit > 100)
        {
            return BadRequest("Limit must be between 1 and 100.");
        }

        var expenseItems = ExpenseItems(userId)
            .OrderByDescending(x => x.CreatedAtUtc)
            .ThenByDescending(x => x.Date)
            .Take(limit);

        var incomeItems = IncomeItems(userId)
            .OrderByDescending(x => x.CreatedAtUtc)
            .ThenByDescending(x => x.Date)
            .Take(limit);

        var items = await expenseItems
            .Concat(incomeItems)
            .OrderByDescending(x => x.CreatedAtUtc)
            .ThenByDescending(x => x.Date)
            .Take(limit)
            .ToListAsync(cancellationToken);

        return Ok(items);
    }

    private IQueryable<ActivityItemDto> ExpenseItems(string userId) =>
        _db.Expenses
            .AsNoTracking()
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .Select(x => new ActivityItemDto
            {
                Type = "expense",
                Id = x.Id,
                CategoryId = x.CategoryId,
                Amount = x.Amount,
                Date = x.Date,
                Status = x.Status.ToString(),
                CreatedAtUtc = x.CreatedAtUtc,
                Note = x.Note
            });

    private IQueryable<ActivityItemDto> IncomeItems(string userId) =>
        _db.Incomes
            .AsNoTracking()
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .Select(x => new ActivityItemDto
            {
                Type = "income",
                Id = x.Id,
                CategoryId = x.CategoryId,
                Amount = x.Amount,
                Date = x.Date,
                Status = x.Status.ToString(),
                CreatedAtUtc = x.CreatedAtUtc,
                Note = x.Note
            });
}
