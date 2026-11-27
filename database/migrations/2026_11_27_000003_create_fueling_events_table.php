<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fueling_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('fueling_plan_id')->constrained()->cascadeOnDelete();
            $table->foreignId('fueling_product_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('waypoint_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedInteger('position_value');
            $table->decimal('servings', 6, 2)->default(1);
            $table->text('notes')->nullable();
            $table->unsignedInteger('sequence')->default(0);
            $table->timestamps();

            $table->index(['fueling_plan_id', 'position_value']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fueling_events');
    }
};
